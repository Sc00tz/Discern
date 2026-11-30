"""Discern's own settings, read from the environment.

Picard's settings (naming scripts, tag options, ...) live in Picard's own
configuration file inside the config directory and are edited from the web UI.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    music_dirs: tuple[Path, ...]
    config_dir: Path
    host: str = "0.0.0.0"
    port: int = 8080
    password: str | None = None
    static_dir: Path | None = None
    acoustid_key: str | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] = os.environ) -> Settings:
        dirs = tuple(
            Path(p).expanduser().resolve() for p in env.get("DISCERN_MUSIC_DIRS", "/music").split(os.pathsep) if p
        )
        static = env.get("DISCERN_STATIC_DIR")
        return cls(
            music_dirs=dirs,
            config_dir=Path(env.get("DISCERN_CONFIG_DIR", "/config")).expanduser().resolve(),
            host=env.get("DISCERN_HOST", "0.0.0.0"),
            port=int(env.get("DISCERN_PORT", "8080")),
            password=env.get("DISCERN_PASSWORD") or None,
            static_dir=Path(static).resolve() if static else None,
            acoustid_key=env.get("DISCERN_ACOUSTID_KEY") or None,
        )

    @property
    def picard_config_file(self) -> Path:
        return self.config_dir / "Picard.ini"

    def prepare_environment(self) -> None:
        """Keep everything Picard writes (cache, plugins, data) inside the config directory.

        Must run before Picard is imported: some of its paths are computed at import time.
        """
        self.config_dir.mkdir(parents=True, exist_ok=True)
        for var, sub in (("XDG_CONFIG_HOME", "xdg/config"), ("XDG_CACHE_HOME", "xdg/cache"), ("XDG_DATA_HOME", "xdg/data")):
            path = self.config_dir / sub
            path.mkdir(parents=True, exist_ok=True)
            os.environ.setdefault(var, str(path))
        plugins = self.config_dir / "plugins"
        plugins.mkdir(parents=True, exist_ok=True)
        os.environ.setdefault("PICARD_PLUGIN_DIR", str(plugins))
        runtime = self.config_dir / "xdg" / "runtime"
        runtime.mkdir(parents=True, exist_ok=True)
        runtime.chmod(0o700)
        os.environ.setdefault("XDG_RUNTIME_DIR", str(runtime))
        # Picard runs on Qt's core only; never try to reach a display.
        os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
