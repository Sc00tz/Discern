"""Runs Picard's headless tagger and lets other threads hand it work.

Picard's core is single-threaded Qt code: its objects may only be touched from
the thread running its event loop. The web server runs on another thread and
uses :meth:`Engine.submit` to run a function on the Qt thread and wait for
its result.
"""

from __future__ import annotations

import concurrent.futures
import functools
import logging
import sys
import time
from collections import deque
from collections.abc import Callable
from typing import Any, TypeVar

import picard.webservice as webservice
from picard import log as picard_log
from picard.cli.headless import HeadlessTagger
from picard.config import get_config
from picard.i18n import gettext
from picard.notification import set_notifier_sink
from PyQt6 import QtCore

from . import __version__, model
from .plugins import Plugins, make_dialogs_harmless
from .paths import MusicRoots
from .settings import Settings

_LOGGER = logging.getLogger(__name__)
T = TypeVar("T")

PROJECT_URL = "https://github.com/Sc00tz/Discern"


class _Invoker(QtCore.QObject):
    """Runs the callables it is sent on the thread it lives on (the Qt thread)."""

    call = QtCore.pyqtSignal(object)

    def __init__(self) -> None:
        super().__init__()
        self.call.connect(self._run, QtCore.Qt.ConnectionType.QueuedConnection)

    def _run(self, item: tuple[Callable[[], Any], concurrent.futures.Future]) -> None:
        fn, future = item
        if not future.set_running_or_notify_cancel():
            return
        try:
            future.set_result(fn())
        except BaseException as err:  # noqa: BLE001 - handed to the waiting thread
            future.set_exception(err)


def _identify_ourselves() -> None:
    """Tell MusicBrainz that requests come from Discern (running Picard's engine), not from Picard."""
    if not webservice.USER_AGENT_STRING.startswith("Discern/"):
        webservice.USER_AGENT_STRING = f"Discern/{__version__} (+{PROJECT_URL}) {webservice.USER_AGENT_STRING}"


class StatusMessages:
    """Picard's status bar messages, which its core reports through the notifier.

    Implements Picard's ``NotifierSink``; the GUI's main window is the other implementation.
    """

    def __init__(self, keep: int = 30) -> None:
        self.messages: deque[dict] = deque(maxlen=keep)
        self.seq = 0

    def set_statusbar_message(self, message: str, *args: Any, **kwargs: Any) -> None:
        if not message:
            return
        echo = kwargs.get("echo", picard_log.debug)
        translate = kwargs.get("translate", gettext)
        params = args[0] if args else ()
        if echo:
            try:
                echo(message % params)
            except (TypeError, ValueError, KeyError):
                echo(message)
        text = translate(message) if translate else message
        if args:
            try:
                text = text % params
            except (TypeError, ValueError, KeyError):
                pass
        level = "error" if echo is picard_log.error else "warning" if echo is picard_log.warning else "info"
        self.seq += 1
        self.messages.append({"seq": self.seq, "text": text, "level": level, "time": time.time()})

    def enable_action(self, action_id: Any, enabled: Any) -> None:
        pass

    def set_processing(self, processing: bool = True) -> None:
        pass

    def flash_busy_cursor(self) -> None:
        pass


class Engine:
    POLL_MS = 250

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.roots = MusicRoots(settings.music_dirs)
        self.ids = model.ObjectIds()
        # Bumped whenever the working set changes; read by the web thread.
        self.revision = 0
        self.busy = False
        self.app: Any = None
        self._fingerprint: int | None = None
        self._last_poll_error: str | None = None
        self.status_messages = StatusMessages()
        # Picard options fixed by the container's environment: name -> why they can't be edited.
        self.locked_options: dict[str, str] = {}
        if settings.acoustid_key:
            self.locked_options["acoustid_apikey"] = "Set by DISCERN_ACOUSTID_KEY in the container's environment."

    def start(self) -> None:
        """Create Picard's application object. Call on the thread that will run :meth:`exec`."""
        _identify_ourselves()
        self.app = HeadlessTagger([sys.argv[0]], config_file=str(self.settings.picard_config_file))
        set_notifier_sink(self.status_messages)
        model.apply_discern_defaults()
        make_dialogs_harmless()
        if self.settings.acoustid_key:
            config = get_config()
            config.setting["acoustid_apikey"] = self.settings.acoustid_key
            config.sync()
        self._invoker = _Invoker()
        self.plugins = Plugins(self.app, self.settings.config_dir / "discern.json")
        self.plugins.load()
        self._timer = QtCore.QTimer()
        self._timer.timeout.connect(self._poll)
        self._timer.start(self.POLL_MS)

    def exec(self) -> int:
        try:
            return self.app.exec()
        finally:
            self.app.run_cleanup()

    def quit(self) -> None:
        if self.app is not None:
            self.app.quit()

    def submit(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> concurrent.futures.Future[T]:
        """Run ``fn`` on the Qt thread and return a future for its result. Safe to call from any thread."""
        future: concurrent.futures.Future[T] = concurrent.futures.Future()
        self._invoker.call.emit((functools.partial(fn, *args, **kwargs), future))
        return future

    def submit_change(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> concurrent.futures.Future[T]:
        """Like :meth:`submit`, for calls that change the working set: browsers are told straight away.

        Needed for changes the fingerprint doesn't see, such as an edited tag value.
        """
        return self.submit(self._changing, fn, *args, **kwargs)

    def _changing(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
        try:
            return fn(*args, **kwargs)
        finally:
            self._poll(force=True)

    def _poll(self, force: bool = False) -> None:
        try:
            fp = hash((model.fingerprint(self.app), self.status_messages.seq))
            self.busy = bool(self.app._has_pending_work())
        except Exception as err:  # noqa: BLE001 - polling must never stop the event loop
            # Runs every POLL_MS: log each distinct failure once, not four times a second.
            if repr(err) != self._last_poll_error:
                self._last_poll_error = repr(err)
                _LOGGER.exception("Couldn't compute the state fingerprint")
            return
        self._last_poll_error = None
        if force or fp != self._fingerprint:
            self._fingerprint = fp
            self.revision += 1

    # Convenience wrappers, each runs on the Qt thread.
    def snapshot(self, columns: list[str] | None = None) -> dict:
        snap = model.snapshot(self.app, self.ids, columns)
        snap["messages"] = list(self.status_messages.messages)
        return snap

    def supported_extensions(self) -> list[str]:
        return list(self.app.format_registry.supported_extensions())
