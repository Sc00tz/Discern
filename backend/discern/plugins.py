"""Picard plugins (Picard 3 plugin API), managed from the web UI.

Picard loads a plugin headless only when its MANIFEST.toml lists the
``headless`` interface. Many plugins were written before headless Picard
existed and list none, so they default to the desktop app only. Their
automatic parts (metadata processors, save hooks) often work headless anyway,
since Picard ignores their GUI registrations without a GUI. Discern lets the
user opt in to such plugins one by one; the opt-in list is kept in Discern's
own settings file.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from picard.config import Option, ProfileConfigSection, get_config
from picard.plugin3.plugin import PluginState
from picard.plugin3.validator import Interface
from PyQt6 import QtCore, QtWidgets

from .model import ActionError

_LOGGER = logging.getLogger(__name__)
_EDITABLE = (bool, int, float, str)


def make_dialogs_harmless() -> None:
    """Turn the message boxes and file pickers a plugin might open into log lines.

    Discern runs Qt without its widget module's application object, so creating
    any dialog would abort the whole process rather than raise an exception.
    """
    if isinstance(QtCore.QCoreApplication.instance(), QtWidgets.QApplication):
        return

    def message(level: int, default: Any) -> Any:
        def show(_parent: Any, title: str = "", text: str = "", *args: Any, **kwargs: Any) -> Any:
            _LOGGER.log(level, "A plugin wanted to show a dialog, %r: %s", title, text)
            return default

        return staticmethod(show)

    box = QtWidgets.QMessageBox
    no = box.StandardButton.No
    box.information = message(logging.INFO, box.StandardButton.Ok)
    box.warning = message(logging.WARNING, box.StandardButton.Ok)
    box.critical = message(logging.ERROR, box.StandardButton.Ok)
    # Questions are answered no: nobody is there to agree to overwriting or deleting anything.
    box.question = message(logging.WARNING, no)
    picker = QtWidgets.QFileDialog
    picker.getExistingDirectory = message(logging.WARNING, "")
    picker.getOpenFileName = message(logging.WARNING, ("", ""))
    picker.getSaveFileName = message(logging.WARNING, ("", ""))


class Plugins:
    """Picard's plugin manager, plus Discern's opt-in for desktop-only plugins."""

    def __init__(self, app: Any, settings_file: Path) -> None:
        self.app = app
        self.settings_file = settings_file
        self.manager = app.get_plugin_manager()
        self.allowed_desktop: set[str] = set(self._read().get("allowed_desktop_plugins", []))
        if self.manager is not None:
            original = self.manager.is_plugin_compatible

            def is_plugin_compatible(plugin: Any) -> bool:
                return original(plugin) or plugin.uuid in self.allowed_desktop

            self.manager.is_plugin_compatible = is_plugin_compatible

    @property
    def available(self) -> bool:
        return self.manager is not None

    def load(self) -> None:
        if self.manager is None:
            return
        blacklisted, failed = self.app.load_plugins()
        for plugin_id, reason in [*blacklisted, *failed]:
            _LOGGER.warning("Plugin %s not loaded: %s", plugin_id, reason)

    # ----- Discern's own settings ----------------------------------------------
    def _read(self) -> dict:
        try:
            return json.loads(self.settings_file.read_text())
        except (OSError, ValueError):
            return {}

    def _write(self) -> None:
        data = self._read()
        data["allowed_desktop_plugins"] = sorted(self.allowed_desktop)
        self.settings_file.write_text(json.dumps(data, indent=2))

    # ----- listing --------------------------------------------------------------
    def _find(self, uuid: str) -> Any:
        for plugin in self._require().plugins:
            if plugin.uuid == uuid:
                return plugin
        raise ActionError("unknown plugin")

    def _require(self) -> Any:
        if self.manager is None:
            raise ActionError("plugins need git support (pygit2), which isn't installed")
        return self.manager

    @staticmethod
    def _options(uuid: str) -> list[dict]:
        section = f"plugin.{uuid}"
        values = ProfileConfigSection(get_config(), section)
        out = []
        for sec, name in sorted(Option.registry):
            if sec != section:
                continue
            option = Option.get(sec, name)
            default = option.default
            kind = type(default).__name__ if isinstance(default, _EDITABLE) else "other"
            out.append({"name": name, "type": kind, "value": values[name] if kind != "other" else None, "default": default if kind != "other" else None})
        return out

    def describe(self, plugin: Any) -> dict:
        if plugin.manifest is None:
            # Read lazily by Picard (e.g. right after an install).
            try:
                plugin.read_manifest()
            except Exception:  # noqa: BLE001 - a broken manifest still lists the plugin
                _LOGGER.warning("Couldn't read the manifest of %s", plugin.plugin_id, exc_info=True)
        manifest = plugin.manifest
        headless = Interface.HEADLESS in plugin.interfaces
        state = plugin.state.value if plugin.state else "unknown"
        return {
            "uuid": plugin.uuid,
            "id": plugin.plugin_id,
            "name": manifest.name() if manifest else plugin.plugin_id,
            "version": manifest.version.short_str() if manifest and manifest.version else "",
            "description": manifest.description() if manifest else "",
            "authors": list(manifest.authors) if manifest else [],
            "homepage": manifest.homepage if manifest else "",
            "url": self.manager.get_plugin_remote_url(plugin) or "",
            "headless": headless,
            "allowed_desktop": plugin.uuid in self.allowed_desktop,
            "enabled": plugin.uuid in self.manager._enabled_plugins,
            "state": state,
            "options": self._options(plugin.uuid) if state == PluginState.ENABLED.value else [],
        }

    def list(self) -> dict:
        if self.manager is None:
            return {"available": False, "plugins": []}
        return {"available": True, "plugins": [self.describe(p) for p in self.manager.plugins]}

    # ----- changes ----------------------------------------------------------------
    def install(self, url: str) -> dict:
        manager = self._require()
        url = url.strip()
        if "://" not in url and not url.startswith("git@"):
            raise ActionError("give the plugin's git repository URL, e.g. https://github.com/user/plugin")
        before = {p.uuid for p in manager.plugins}
        try:
            manager.install_plugin(url)
        except Exception as err:  # noqa: BLE001 - the manager raises many kinds of errors
            raise ActionError(f"couldn't install the plugin: {err}") from None
        new = [p for p in manager.plugins if p.uuid not in before]
        if not new:
            raise ActionError("the plugin is already installed")
        plugin = new[0]
        if Interface.HEADLESS in plugin.interfaces:
            self.enable(plugin.uuid, allow_desktop=False)
        return self.describe(plugin)

    def enable(self, uuid: str, allow_desktop: bool) -> dict:
        plugin = self._find(uuid)
        if allow_desktop and Interface.HEADLESS not in plugin.interfaces:
            self.allowed_desktop.add(uuid)
            self._write()
        try:
            self.manager.enable_plugin(plugin)
        except Exception as err:  # noqa: BLE001
            raise ActionError(f"couldn't enable {plugin.plugin_id}: {err}") from None
        return self.describe(plugin)

    def disable(self, uuid: str) -> dict:
        plugin = self._find(uuid)
        try:
            self.manager.disable_plugin(plugin)
        except Exception as err:  # noqa: BLE001
            raise ActionError(f"couldn't disable {plugin.plugin_id}: {err}") from None
        self.allowed_desktop.discard(uuid)
        self._write()
        return self.describe(plugin)

    def update(self, uuid: str) -> dict:
        plugin = self._find(uuid)
        try:
            self.manager.update_plugin(plugin)
        except Exception as err:  # noqa: BLE001
            raise ActionError(f"couldn't update {plugin.plugin_id}: {err}") from None
        return self.describe(plugin)

    def uninstall(self, uuid: str) -> dict:
        plugin = self._find(uuid)
        if plugin.state == PluginState.ENABLED:
            self.disable(uuid)
        try:
            self.manager.uninstall_plugin(plugin)
        except Exception as err:  # noqa: BLE001
            raise ActionError(f"couldn't uninstall {plugin.plugin_id}: {err}") from None
        self.allowed_desktop.discard(uuid)
        self._write()
        return {"uninstalled": uuid}

    def set_options(self, uuid: str, values: dict[str, Any]) -> dict:
        plugin = self._find(uuid)
        known = {o["name"]: o for o in self._options(uuid)}
        section = ProfileConfigSection(get_config(), f"plugin.{uuid}")
        for name, value in values.items():
            opt = known.get(name)
            if opt is None or opt["type"] == "other":
                raise ActionError(f"{name} can't be set here")
            expected = {"bool": bool, "int": int, "float": (int, float), "str": str}[opt["type"]]
            if not isinstance(value, expected) or (opt["type"] != "bool" and isinstance(value, bool)):
                raise ActionError(f"{name}: expected {opt['type']}")
            section[name] = value
        get_config().sync()
        return self.describe(plugin)
