"""The model layer against Picard's real headless engine (no network: no lookups)."""

from __future__ import annotations

import pytest

from discern import model


def run(engine, fn, *args):
    result = fn(*args)
    assert engine.app.run_until_idle(30), "Picard didn't finish in time"
    return result


@pytest.fixture(scope="module")
def loaded(engine):
    root = engine.settings.music_dirs[0]
    run(engine, model.run_action, engine.ids, engine.roots, "add", [], None, None, [str(root / "incoming")])
    return engine


def test_add_loads_files(loaded):
    snap = model.snapshot(loaded.app, loaded.ids)
    names = sorted(f["name"] for f in snap["files"].values())
    assert names == ["test.flac", "test.mp3", "test.ogg"]
    assert sorted(snap["unclustered"]) == sorted(snap["files"])
    assert snap["status"]["busy"] is False


def test_add_outside_music_is_refused(engine, tmp_path):
    with pytest.raises(model.ActionError):
        model.run_action(engine.ids, engine.roots, "add", [], None, None, [str(tmp_path)])


def test_unknown_ids_are_refused(loaded):
    with pytest.raises(model.ActionError):
        model.run_action(loaded.ids, loaded.roots, "save", ["f999999"], None, None, [])


def test_metadata_view_and_edit(loaded):
    snap = model.snapshot(loaded.app, loaded.ids)
    fid = next(f["id"] for f in snap["files"].values() if f["name"] == "test.flac")
    view = model.metadata_view(loaded.ids, [fid])
    rows = {r["tag"]: r for r in view["rows"]}
    assert rows["title"]["kind"] == "unchanged"
    assert view["objects"] == 1

    model.edit_tag(loaded.ids, [fid], "comment", ["from a test"], False)
    rows = {r["tag"]: r for r in model.metadata_view(loaded.ids, [fid])["rows"]}
    assert rows["comment"]["kind"] == "added"
    assert rows["comment"]["values"] == ["from a test"]
    assert model.snapshot(loaded.app, loaded.ids)["files"][fid]["state"] == "changed"

    model.edit_tag(loaded.ids, [fid], "comment", None, True)
    rows = {r["tag"]: r for r in model.metadata_view(loaded.ids, [fid])["rows"]}
    assert "comment" not in rows


def test_cluster(loaded):
    run(loaded, model.run_action, loaded.ids, loaded.roots, "cluster", ["unclustered"], None, None, [])
    snap = model.snapshot(loaded.app, loaded.ids)
    clustered = {fid for c in snap["clusters"] for fid in c["files"]}
    assert clustered | set(snap["unclustered"]) == set(snap["files"])


def test_moving_files_needs_a_destination_inside_music(loaded):
    with pytest.raises(model.ActionError, match="(?i)destination"):
        model.set_options(loaded.roots, {"move_files": True, "move_files_to": "/somewhere/else"})
    dest = str(loaded.settings.music_dirs[0] / "Library")
    assert model.set_options(loaded.roots, {"move_files": True, "move_files_to": dest})["saved"]
    model.set_options(loaded.roots, {"move_files": False})


def test_options_types_are_checked(loaded):
    with pytest.raises(model.ActionError):
        model.set_options(loaded.roots, {"rename_files": "yes"})
    with pytest.raises(model.ActionError):
        model.set_options(loaded.roots, {"no_such_option": 1})


def test_naming_preview_and_user_script(loaded):
    preview = model.naming_preview(loaded.ids, loaded.roots, [], "$upper(%title%)")
    assert preview and all(row["new"].startswith("music/") for row in preview)
    view = model.set_naming(None, "Mine", "%artist%/%title%")
    assert view["active"] not in {s["id"] for s in view["scripts"] if s["preset"]}
    assert any(s["title"] == "Mine" and not s["preset"] for s in view["scripts"])


def test_picard_status_messages_reach_the_snapshot(loaded):
    """Scanning without an AcoustID key is refused by Picard with a status message, and Discern shows it."""
    model.set_options(loaded.roots, {"acoustid_apikey": ""})
    snap = loaded.snapshot()
    fid = next(f["id"] for f in snap["files"].values() if f["name"] == "test.mp3")
    run(loaded, model.run_action, loaded.ids, loaded.roots, "scan", [fid], None, None, [])
    last = loaded.snapshot()["messages"][-1]
    assert last["level"] == "error"
    assert "API key" in last["text"] and "test.mp3" in last["text"]


def test_locked_options_cant_be_changed(loaded):
    locked = {"acoustid_apikey": "Set by DISCERN_ACOUSTID_KEY in the container's environment."}
    with pytest.raises(model.ActionError, match="DISCERN_ACOUSTID_KEY"):
        model.set_options(loaded.roots, {"acoustid_apikey": "other"}, locked)
    opt = next(o for g in model.options_view(locked)["groups"] for o in g["options"] if o["name"] == "acoustid_apikey")
    assert opt["editable"] is False and "DISCERN_ACOUSTID_KEY" in opt["locked"]


def test_release_cover_is_discerns_default(engine):
    # The test config starts empty, so Discern's default applies.
    groups = model.options_view()["groups"]
    assert next(o for g in groups for o in g["options"] if o["name"] == "cover_source")["value"] == "release"


def test_cover_source_reorders_picards_providers(loaded):
    def source():
        groups = model.options_view()["groups"]
        return next(o for g in groups for o in g["options"] if o["name"] == "cover_source")["value"]

    model.set_options(loaded.roots, {"cover_source": "release"})
    assert source() == "release"
    names = [p[0] for p in model.get_config().setting["ca_providers"]]
    assert names.index("Cover Art Archive") < names.index("CaaReleaseGroup")
    model.set_options(loaded.roots, {"cover_source": "release_group"})
    assert source() == "release_group"
    with pytest.raises(model.ActionError):
        model.set_options(loaded.roots, {"cover_source": "nonsense"})


def test_columns_use_picards_values(loaded):
    keys = [c["key"] for c in model.columns_catalog()]
    assert {"releasetype", "tracknumber", "label", "~filesize", "~bitrate"} <= set(keys)
    snap = model.snapshot(loaded.app, loaded.ids, ["~filesize", "~extension", "not-a-column"])
    f = next(f for f in snap["files"].values() if f["name"] == "test.flac")
    assert f["cols"]["~extension"] == "flac"
    assert f["cols"]["~filesize"].endswith("KiB")
    assert "not-a-column" not in f["cols"]
    assert model.snapshot(loaded.app, loaded.ids)["files"][f["id"]]["cols"] == {}
