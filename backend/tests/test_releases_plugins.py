"""Release choosing and plugin management: the parts that need no network."""

from __future__ import annotations

import pytest
from PyQt6 import QtWidgets

from discern import model, plugins, releases


def test_versions_need_an_album(engine):
    snap = engine.snapshot()
    with pytest.raises(model.ActionError):
        releases.versions(engine.ids, "unclustered")
    if snap["files"]:
        with pytest.raises(model.ActionError):
            releases.versions(engine.ids, next(iter(snap["files"])))


def test_use_release_needs_files(engine):
    with pytest.raises(model.ActionError):
        releases.use_release(engine.ids, [], "6a09041b-0f79-3278-88d9-0552dd28d37f")


def test_release_rows_read_the_search_result():
    node = {
        "id": "r1",
        "title": "OK Computer",
        "artist-credit": [{"name": "Radiohead", "joinphrase": ""}],
        "date": "1997-06-16",
        "country": "GB",
        "media": [{"format": "CD", "track-count": 12}, {"format": "CD", "track-count": 3}],
        "label-info": [{"catalog-number": "NODATA 02", "label": {"name": "Parlophone"}}],
        "release-group": {"primary-type": "Album", "secondary-types": ["Compilation"]},
        "score": 100,
    }
    row = releases._describe_release(node, 0.91234)
    assert row["artist"] == "Radiohead"
    assert row["format"] == "2×CD"
    assert row["tracks"] == "12 + 3"
    assert row["label"] == "Parlophone" and row["catnum"] == "NODATA 02"
    assert row["type"] == "Album + Compilation"
    assert row["similarity"] == 0.912


def test_plugin_dialogs_never_open(engine):
    """A plugin's message box must not abort Discern: it is logged and answered "no"."""
    box = QtWidgets.QMessageBox
    assert box.question(None, "Overwrite?", "really?") == box.StandardButton.No
    assert box.critical(None, "Oops", "failed") == box.StandardButton.Ok
    assert QtWidgets.QFileDialog.getExistingDirectory(None, "Pick") == ""


def test_desktop_plugins_need_an_opt_in(engine, tmp_path):
    p = plugins.Plugins(engine.app, tmp_path / "discern.json")
    if not p.available:
        pytest.skip("no git support")
    assert p.list()["plugins"] == []
    with pytest.raises(model.ActionError):
        p.enable("no-such-plugin", allow_desktop=True)
    with pytest.raises(model.ActionError, match="URL"):
        p.install("lrclib")
