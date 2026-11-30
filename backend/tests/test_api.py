"""The HTTP layer, with a stand-in engine: no Picard needed."""

import base64
import concurrent.futures

import pytest
from fastapi.testclient import TestClient

from discern.api import create_app
from discern.paths import MusicRoots
from discern.settings import Settings


class FakeEngine:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.roots = MusicRoots(settings.music_dirs)
        self.revision = 3
        self.busy = False
        self.changes = 0
        self.locked_options = {}

    def submit(self, fn, *args, **kwargs):
        future = concurrent.futures.Future()
        try:
            future.set_result(fn(*args, **kwargs))
        except BaseException as err:  # noqa: BLE001
            future.set_exception(err)
        return future

    def submit_change(self, fn, *args, **kwargs):
        self.changes += 1
        return self.submit(fn, *args, **kwargs)

    def supported_extensions(self):
        return [".mp3"]


@pytest.fixture
def music(tmp_path):
    root = tmp_path / "music"
    root.mkdir()
    (root / "a.mp3").write_bytes(b"")
    return root


def client(music, tmp_path, password=None):
    settings = Settings(music_dirs=(music,), config_dir=tmp_path / "config", password=password)
    return TestClient(create_app(FakeEngine(settings)))


def test_browse(music, tmp_path):
    c = client(music, tmp_path)
    res = c.get("/api/fs", params={"path": str(music)})
    assert res.status_code == 200
    assert [e["name"] for e in res.json()["entries"]] == ["a.mp3"]


def test_browse_outside_is_400(music, tmp_path):
    c = client(music, tmp_path)
    res = c.get("/api/fs", params={"path": str(tmp_path)})
    assert res.status_code == 400
    assert "outside the music folders" in res.json()["detail"]


def test_password(music, tmp_path):
    c = client(music, tmp_path, password="s3cret")
    assert c.get("/api/info").status_code == 401
    assert c.get("/api/health").status_code == 200
    good = base64.b64encode(b"anyone:s3cret").decode()
    bad = base64.b64encode(b"anyone:nope").decode()
    assert c.get("/api/info", headers={"Authorization": f"Basic {bad}"}).status_code == 401
    assert c.get("/api/info", headers={"Authorization": f"Basic {good}"}).status_code == 200


def test_events_announce_the_revision(music, tmp_path):
    c = client(music, tmp_path)
    with c.websocket_connect("/api/events") as ws:
        assert ws.receive_json() == {"revision": 3, "busy": False}
