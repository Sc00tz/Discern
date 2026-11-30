"""Start Discern: Picard's engine on the main thread, the web server beside it."""

from __future__ import annotations

import logging
import signal
import threading

import uvicorn

from .settings import Settings


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = Settings.from_env()
    # Before anything imports Picard: it reads some of these paths at import time.
    settings.prepare_environment()

    from .api import create_app
    from .engine import Engine

    engine = Engine(settings)
    engine.start()

    server = uvicorn.Server(uvicorn.Config(create_app(engine), host=settings.host, port=settings.port, log_level="info"))
    web = threading.Thread(target=server.run, name="web", daemon=True)
    web.start()

    def stop(*_: object) -> None:
        server.should_exit = True
        engine.quit()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    logging.getLogger("discern").info(
        "Discern on http://%s:%d, music folders: %s",
        settings.host, settings.port, ", ".join(str(p) for p in settings.music_dirs),
    )
    code = engine.exec()
    server.should_exit = True
    web.join(timeout=5)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
