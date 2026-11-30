"""Shared fixtures.

Picard's headless tagger is a process-wide singleton, so one is started for the
whole test session, on the main thread like in Discern itself.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest

SAMPLES = ("test.mp3", "test.flac", "test.ogg")


def picard_test_data() -> Path | None:
    """Picard's own sample audio files, when the Picard source tree is available."""
    try:
        import picard
    except ImportError:
        return None
    data = Path(picard.__file__).resolve().parents[1] / "test" / "data"
    return data if all((data / s).is_file() for s in SAMPLES) else None


@pytest.fixture(scope="session")
def engine(tmp_path_factory):
    data = picard_test_data()
    if data is None:
        pytest.skip("needs the Picard source tree (with test/data) on PYTHONPATH")
    base = tmp_path_factory.mktemp("discern")
    music = base / "music"
    (music / "incoming").mkdir(parents=True)
    for name in SAMPLES:
        shutil.copy(data / name, music / "incoming" / name)
    from discern.settings import Settings

    settings = Settings(music_dirs=(music,), config_dir=base / "config")
    settings.prepare_environment()
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    from discern.engine import Engine

    eng = Engine(settings)
    eng.start()
    yield eng
    eng.app.run_cleanup()
