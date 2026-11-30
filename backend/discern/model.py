"""Picard's working set as JSON, and the operations the web UI can apply to it.

Everything here touches Picard objects, so it must run on the Qt thread
(see :class:`discern.engine.Engine`).
"""

from __future__ import annotations

import itertools
import uuid
import weakref
from collections.abc import Iterable
from typing import Any

from picard import PICARD_VERSION_STR
from picard.album import Album
from picard.cli.engine.options import option_kind
from picard.cluster import Cluster, ClusterList, UnclusteredFiles
from picard.config import Option, get_config
from picard.file import File
from picard.script import get_file_naming_script, get_file_naming_script_presets
from picard.tagdiff import TagStatus, build_tag_diff, selection_of
from picard.tags import display_tag_name
from picard.track import Track
from picard.util.mbentity import parse_mb_entity
from picard.workspace import workspace

from .paths import MusicRoots, PathError

# The values of an option the browser can't edit as text (dicts, lists of tuples).
_EDITABLE_KINDS = {"bool", "int", "float", "text", "list"}


class ActionError(ValueError):
    """The request can't be carried out (bad ids, nothing to act on, ...)."""


class ObjectIds:
    """Stable string ids for Picard objects, which the browser uses to refer to them."""

    PREFIX = ((File, "f"), (Track, "t"), (Album, "a"), (Cluster, "c"))

    def __init__(self) -> None:
        self._objects: weakref.WeakValueDictionary[str, Any] = weakref.WeakValueDictionary()
        self._counter = itertools.count(1)

    def id_of(self, obj: Any) -> str:
        oid = getattr(obj, "_discern_id", None)
        if oid is None:
            prefix = next((p for cls, p in self.PREFIX if isinstance(obj, cls)), "o")
            oid = f"{prefix}{next(self._counter)}"
            obj._discern_id = oid
            self._objects[oid] = obj
        return oid

    def get(self, oid: str) -> Any:
        if oid == "clusters":
            return workspace().clusters
        if oid == "unclustered":
            return workspace().unclustered_files
        return self._objects.get(oid)

    def resolve(self, oids: Iterable[str]) -> list[Any]:
        found = []
        for oid in oids:
            obj = self.get(oid)
            if obj is None:
                raise ActionError(f"unknown or removed item: {oid}")
            found.append(obj)
        return found


# ----- columns -------------------------------------------------------------------

# The columns of Picard's file and album views (picard/ui/itemviews/columns.py), in its
# order, plus a few release fields Picard only offers as custom columns. Title and
# Length are always sent. (key, title, align, group)
COLUMNS: list[tuple[str, str, str, str]] = [
    ("artist", "Artist", "left", "Track"),
    ("albumartist", "Album Artist", "left", "Album"),
    ("composer", "Composer", "left", "Track"),
    ("album", "Album", "left", "Album"),
    ("discsubtitle", "Disc Subtitle", "left", "Album"),
    ("tracknumber", "Track No.", "right", "Track"),
    ("discnumber", "Disc No.", "right", "Album"),
    ("catalognumber", "Catalog No.", "left", "Album"),
    ("barcode", "Barcode", "left", "Album"),
    ("media", "Media", "left", "Album"),
    ("releasetype", "Release Type", "left", "Album"),
    ("releasestatus", "Release Status", "left", "Album"),
    ("releasecountry", "Release Country", "left", "Album"),
    ("label", "Label", "left", "Album"),
    ("date", "Date", "left", "Album"),
    ("originaldate", "Original Release Date", "left", "Album"),
    ("originalyear", "Original Year", "left", "Album"),
    ("releasedate", "Release Date", "left", "Album"),
    ("genre", "Genre", "left", "Track"),
    ("isrc", "ISRC", "left", "Track"),
    ("~iswc", "ISWC", "left", "Track"),
    ("~filesize", "Size", "right", "File"),
    ("~format", "File Type", "left", "File"),
    ("~bitrate", "Bitrate", "right", "File"),
    ("~dirname", "Directory", "left", "File"),
    ("~filename", "File Name", "left", "File"),
    ("~extension", "File Extension", "left", "File"),
    ("~fingerprint", "Fingerprint", "left", "File"),
    ("covercount", "Cover", "right", "Image"),
    ("coverdimensions", "Cover Dimensions", "left", "Image"),
    ("~modified", "Modified", "left", "Album"),
    ("~complete", "Complete", "left", "Album"),
]
COLUMN_KEYS = {c[0] for c in COLUMNS}


def columns_catalog() -> list[dict]:
    return [{"key": k, "title": t, "align": a, "group": g} for k, t, a, g in COLUMNS]


def _column(obj: Any, key: str) -> str:
    """The text Picard's views show for ``obj`` in column ``key``."""
    try:
        if key == "~fingerprint":
            return "Yes" if isinstance(obj, File) and obj.acoustid_fingerprint else ""
        if key == "~modified":
            return ("Yes" if obj.get_num_unsaved_files() else "No") if isinstance(obj, Album) else ""
        if key == "~complete":
            return ("Yes" if obj.is_complete() else "No") if isinstance(obj, Album) and obj.loaded else ""
        value = obj.column(key)
    except Exception:  # noqa: BLE001 - one odd value must not break the whole view
        return ""
    if isinstance(value, (list, tuple)):
        return "; ".join(str(v) for v in value)
    return "" if value is None else str(value)


def _cols(obj: Any, keys: list[str]) -> dict[str, str]:
    return {k: _column(obj, k) for k in keys}


# ----- snapshot ---------------------------------------------------------------


def _file_json(f: File, ids: ObjectIds) -> dict:
    m = f.metadata
    return {
        "id": ids.id_of(f),
        "name": f.base_filename,
        "path": f.filename,
        "state": f.state.name.lower(),
        "similarity": round(f.similarity, 3),
        "title": m["title"] or f.base_filename,
        "artist": m["artist"],
        "length": m.length or 0,
        "errors": list(f.errors),
    }


def _track_json(t: Track, ids: ObjectIds) -> dict:
    m = t.metadata
    return {
        "id": ids.id_of(t),
        "number": m["tracknumber"],
        "disc": m["discnumber"],
        "title": m["title"],
        "artist": m["artist"],
        "length": m.length or 0,
        "files": [ids.id_of(f) for f in t.files],
    }


def _album_json(a: Album, ids: ObjectIds) -> dict:
    m = a.metadata
    tracks = [_track_json(t, ids) for t in a.tracks]
    return {
        "id": ids.id_of(a),
        "mbid": a.id,
        "title": m["album"] or a.id,
        "artist": m["albumartist"],
        "date": m["date"],
        "loaded": bool(a.loaded),
        "errors": list(a.errors),
        "has_cover": bool(m.images),
        "tracks": tracks,
        "unmatched": [ids.id_of(f) for f in a.unmatched_files.files],
        "matched": sum(1 for t in tracks if t["files"]),
    }


def _cluster_json(c: Cluster, ids: ObjectIds) -> dict:
    return {
        "id": ids.id_of(c),
        "title": c.metadata["album"],
        "artist": c.metadata["albumartist"],
        "files": [ids.id_of(f) for f in c.files],
    }


def _status(app: Any) -> dict:
    w = workspace()
    ws = getattr(app, "_webservice", None)
    return {
        "files": len(w.files),
        "pending_files": w.pending_files_count,
        "pending_requests": ws.pending_requests_count() if ws is not None else 0,
        "busy": bool(app._has_pending_work()),
    }


def snapshot(app: Any, ids: ObjectIds, columns: list[str] | None = None) -> dict:
    """The working set; ``columns`` are the extra columns the browser shows."""
    w = workspace()
    keys = [k for k in (columns or []) if k in COLUMN_KEYS]
    files = {}
    for f in w.files.values():
        data = _file_json(f, ids)
        data["cols"] = _cols(f, keys)
        files[data["id"]] = data
    clusters = []
    for c in w.clusters:
        data = _cluster_json(c, ids)
        data["cols"] = _cols(c, keys)
        clusters.append(data)
    albums = []
    for a in w.albums.values():
        data = _album_json(a, ids)
        data["cols"] = _cols(a, keys)
        for track_data, track in zip(data["tracks"], a.tracks, strict=True):
            track_data["cols"] = _cols(track, keys)
        albums.append(data)
    return {
        "status": _status(app),
        "unclustered": [ids.id_of(f) for f in w.unclustered_files.files],
        "clusters": clusters,
        "albums": albums,
        "files": files,
    }


def fingerprint(app: Any) -> int:
    """A cheap hash that changes whenever the snapshot would: polled to tell browsers to refresh."""
    w = workspace()
    parts: list[Any] = [tuple(_status(app).values())]
    for f in w.files.values():
        parts.append((id(f), f.state, id(f.parent_item), f.similarity, len(f.errors)))
    for c in w.clusters:
        parts.append((id(c), len(c.files)))
    for a in w.albums.values():
        parts.append((id(a), a.loaded, len(a.errors), len(a.metadata.images), len(a.tracks)))
    return hash(tuple(parts))


# ----- actions ----------------------------------------------------------------


def files_of(objs: Iterable[Any]) -> list[File]:
    files: list[File] = []
    for obj in objs:
        if isinstance(obj, File):
            files.append(obj)
        elif hasattr(obj, "iterfiles"):
            files.extend(obj.iterfiles())
    return list(dict.fromkeys(files))


def run_action(ids: ObjectIds, roots: MusicRoots, action: str, oids: list[str], target: str | None, text: str | None, paths: list[str]) -> dict:
    w = workspace()
    if action == "add":
        try:
            resolved = [str(roots.resolve(p)) for p in paths]
        except PathError as err:
            raise ActionError(str(err)) from None
        if not resolved:
            raise ActionError("nothing to add")
        w.add_paths(resolved)
        return {"added": len(resolved)}
    if action == "load":
        ref = parse_mb_entity(text or "", default_entity="release")
        if ref is None:
            raise ActionError("paste a MusicBrainz release, recording or release group link or ID")
        if ref.entity == "release":
            w.load_album(ref.id)
        else:
            w.load_mbid(ref.entity, ref.id)
        return {"loaded": ref.entity}

    objs = ids.resolve(oids)
    if action == "move":
        dest = ids.get(target or "")
        if dest is None:
            raise ActionError("unknown drop target")
        files = files_of(objs)
        if isinstance(dest, ClusterList):
            w.cluster(files)
        else:
            w.move_files(files, dest)
        return {"moved": len(files)}
    if not objs:
        raise ActionError("select something first")
    if action == "cluster":
        w.cluster(objs)
    elif action == "lookup":
        w.autotag(objs)
    elif action == "scan":
        w.analyze(objs)
    elif action == "save":
        w.save(objs)
    elif action == "remove":
        w.remove(objs)
    elif action == "refresh":
        w.refresh(objs)
    else:
        raise ActionError(f"unknown action: {action}")
    return {}


# ----- metadata ---------------------------------------------------------------


def _kind(status: int, removed: bool) -> str:
    if removed:
        return "removed"
    if status & TagStatus.CHANGED == TagStatus.CHANGED:
        return "changed"
    if status & TagStatus.ADDED:
        return "added"
    if status & TagStatus.REMOVED:
        return "removed"
    return "unchanged"


def _values(counter: Any, tag: str) -> list[str] | None:
    """The exact values when every selected item agrees, for editing."""
    status = counter.status(tag)
    if status.is_grouped:
        return None
    value = counter[tag]
    return [value] if isinstance(value, str) else list(value)


def metadata_view(ids: ObjectIds, oids: list[str]) -> dict:
    objs = [o for o in ids.resolve(oids) if not isinstance(o, (UnclusteredFiles, ClusterList))]
    sel = selection_of(objs)
    if not sel.files and not sel.tracks:
        return {"rows": [], "objects": 0, "images": _images(objs, ids)}
    settings = get_config().setting.as_dict()
    changes_first = bool(get_config().persist["show_changes_first"])
    diff = build_tag_diff(sel.files, sel.tracks, settings, changes_first=changes_first)
    rows = []
    for tag in diff.tag_names:
        old = diff.old.display_value(tag)
        new = diff.new.display_value(tag)
        removed = tag in diff.removed_tags
        rows.append({
            "tag": tag,
            "name": display_tag_name(tag),
            "old": old.text if tag in diff.old else "",
            "new": "" if removed else (new.text if tag in diff.new else ""),
            "grouped": old.is_grouped or new.is_grouped,
            "values": None if removed else _values(diff.new, tag),
            "kind": _kind(diff.tag_status(tag), removed),
            "readonly": diff.is_readonly(tag),
            "removable": diff.is_removable(tag),
        })
    return {"rows": rows, "objects": diff.objects, "images": _images(objs, ids)}


def _images(objs: list[Any], ids: ObjectIds) -> list[dict]:
    """Cover art of the first selected item: what the cover art box shows."""
    if not objs:
        return []
    obj = objs[0]
    oid = ids.id_of(obj)
    out = []
    for which, md in (("new", obj.metadata), ("orig", getattr(obj, "orig_metadata", None))):
        if md is None:
            continue
        for index, image in enumerate(md.images):
            out.append({
                "url": f"/api/image/{oid}/{which}/{index}",
                "which": which,
                "types": image.types_as_string(),
                "width": image.width,
                "height": image.height,
                "mime": image.mimetype,
            })
    return out


def image_bytes(ids: ObjectIds, oid: str, which: str, index: int) -> tuple[bytes, str] | None:
    obj = ids.get(oid)
    if obj is None:
        return None
    md = obj.metadata if which == "new" else getattr(obj, "orig_metadata", None)
    if md is None or not 0 <= index < len(md.images):
        return None
    image = md.images[index]
    return image.data, image.mimetype or "application/octet-stream"


def edit_tag(ids: ObjectIds, oids: list[str], tag: str, values: list[str] | None, revert: bool) -> dict:
    tag = tag.strip()
    if not tag:
        raise ActionError("no tag name")
    objs = [o for o in ids.resolve(oids) if not isinstance(o, (UnclusteredFiles, ClusterList))]
    sel = selection_of(objs)
    for obj in sel.objects:
        if revert:
            orig = getattr(obj, "orig_metadata", None)
            if orig is None:
                continue
            if tag in orig:
                obj.metadata[tag] = orig.getall(tag)
            else:
                del obj.metadata[tag]
        else:
            vals = [v for v in (values or []) if v != ""]
            if vals:
                obj.metadata[tag] = vals
            else:
                del obj.metadata[tag]
        obj.update()
    return {"edited": len(sel.objects)}


# ----- options ----------------------------------------------------------------

# The options shown on the main options page, grouped like Picard's option pages.
OPTION_GROUPS: list[tuple[str, list[tuple[str, str]]]] = [
    ("File naming", [
        ("rename_files", "Rename files when saving"),
        ("move_files", "Move files when saving"),
        ("move_files_to", "Destination directory"),
        ("move_additional_files", "Move additional files (images, logs, ...)"),
        ("move_additional_files_pattern", "Additional files pattern"),
        ("delete_empty_dirs", "Delete empty directories"),
        ("windows_compatibility", "Windows compatible file names"),
        ("ascii_filenames", "Replace non-ASCII characters"),
    ]),
    ("Tags", [
        ("enable_tag_saving", "Write tags to files"),
        ("clear_existing_tags", "Clear existing tags"),
        ("preserve_timestamps", "Preserve timestamps of tagged files"),
        ("write_id3v23", "Write ID3v2.3 tags (instead of v2.4)"),
        ("id3v23_join_with", "ID3v2.3 multi-value separator"),
        ("remove_id3_from_flac", "Remove ID3 tags from FLAC files"),
        ("remove_ape_from_mp3", "Remove APEv2 tags from MP3 files"),
    ]),
    ("Cover art", [
        ("save_images_to_tags", "Embed cover images into tags"),
        ("embed_only_one_front_image", "Embed only a single front image"),
        ("save_images_to_files", "Save cover images as separate files"),
        ("cover_image_filename", "Cover image file name"),
    ]),
    ("Metadata", [
        ("translate_artist_names", "Translate artist names to preferred locale"),
        ("standardize_artists", "Use standardized artist names"),
        ("convert_punctuation", "Convert Unicode punctuation to ASCII"),
        ("release_ars", "Use release relationships"),
        ("track_ars", "Use track and recording relationships"),
        ("guess_tracknumber_and_title", "Guess track number and title from file name"),
        ("va_name", "Various artists name"),
        ("nat_name", "Standalone recordings name"),
        ("use_genres", "Use genres from MusicBrainz"),
        ("max_genres", "Maximum number of genres"),
    ]),
    ("Matching", [
        ("cluster_lookup_threshold", "Minimal similarity for cluster lookups"),
        ("file_lookup_threshold", "Minimal similarity for file lookups"),
        ("track_matching_threshold", "Minimal similarity for matching files to tracks"),
        ("cluster_new_files", "Cluster files when adding them"),
        ("analyze_new_files", "Scan files with AcoustID when adding them"),
    ]),
    ("Fingerprinting", [
        ("fingerprinting_system", "Fingerprinting system (acoustid, or empty to disable)"),
        ("acoustid_fpcalc", "fpcalc executable"),
        ("acoustid_apikey", "AcoustID API key (needed to scan files; get one at acoustid.org)"),
    ]),
]


def _plain(value: Any) -> Any:
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    if isinstance(value, (bool, int, float, str)) or value is None:
        return value
    return str(value)


def _describe(name: str, title: str | None = None, locked: dict[str, str] | None = None) -> dict | None:
    option = Option.get("setting", name)
    if option is None:
        return None
    kind = option_kind(option)
    return {
        "name": name,
        "title": title or (option.title or name),
        "type": kind,
        "value": _plain(get_config().setting[name]),
        "default": _plain(option.default),
        "editable": kind in _EDITABLE_KINDS and name not in (locked or {}),
        "locked": (locked or {}).get(name),
    }


# Which cover Picard downloads first. Picard 3 starts with the release group's cover (PICARD-2109),
# the image MusicBrainz shows for the album as a whole, which can come from another edition.
COVER_SOURCES = [
    ("release", "This release's own cover (falls back to the album's usual cover)"),
    ("release_group", "The album's usual cover, whichever edition it comes from (Picard 3's default)"),
]


def apply_discern_defaults() -> None:
    """Settings where Discern's default differs from Picard's; a choice the user made is kept.

    Cover art: the release's own cover first. Tagging a specific edition with another
    edition's artwork surprises people who pick releases by hand.
    """
    config = get_config()
    if "ca_providers" not in config.setting:
        config.setting["ca_providers"] = _set_cover_source("release")
        config.sync()
_RELEASE_PROVIDER = "Cover Art Archive"
_GROUP_PROVIDER = "CaaReleaseGroup"


def _cover_source() -> str:
    names = [p[0] for p in get_config().setting["ca_providers"]]
    if _RELEASE_PROVIDER in names and _GROUP_PROVIDER in names and names.index(_RELEASE_PROVIDER) < names.index(_GROUP_PROVIDER):
        return "release"
    return "release_group"


def _set_cover_source(source: str) -> list:
    providers = [list(p) for p in get_config().setting["ca_providers"]]
    by_name = {p[0]: p for p in providers}
    for name in (_RELEASE_PROVIDER, _GROUP_PROVIDER):
        by_name.setdefault(name, [name, True])
        by_name[name][1] = True
    first, second = (_RELEASE_PROVIDER, _GROUP_PROVIDER) if source == "release" else (_GROUP_PROVIDER, _RELEASE_PROVIDER)
    rest = [p for p in providers if p[0] not in {first, second}]
    return [tuple(by_name[first]), tuple(by_name[second]), *(tuple(p) for p in rest)]


def options_view(locked: dict[str, str] | None = None) -> dict:
    groups = []
    for title, items in OPTION_GROUPS:
        described = [d for d in (_describe(n, t, locked) for n, t in items) if d]
        if title == "Cover art":
            described.insert(0, {
                "name": "cover_source",
                "title": "Cover art to use",
                "type": "choice",
                "choices": [{"value": v, "label": label} for v, label in COVER_SOURCES],
                "value": _cover_source(),
                "default": "release",
                "editable": True,
                "locked": None,
            })
        if described:
            groups.append({"title": title, "options": described})
    return {"groups": groups, "naming": naming_view(), "picard_version": PICARD_VERSION_STR}


def all_options(query: str | None, locked: dict[str, str] | None = None) -> list[dict]:
    q = (query or "").lower()
    out = []
    for section, name in sorted(Option.registry):
        if section != "setting":
            continue
        d = _describe(name, locked=locked)
        if d and (not q or q in name.lower() or q in str(d["title"]).lower()):
            out.append(d)
    return out


def _coerce(option: Option, kind: str, value: Any) -> Any:
    if kind == "bool":
        if not isinstance(value, bool):
            raise ActionError(f"{option.name}: expected true or false")
        return value
    if kind == "int":
        if isinstance(value, bool) or not isinstance(value, (int, float, str)):
            raise ActionError(f"{option.name}: expected a whole number")
        try:
            return int(value)
        except ValueError:
            raise ActionError(f"{option.name}: expected a whole number") from None
    if kind == "float":
        try:
            return float(value)
        except (TypeError, ValueError):
            raise ActionError(f"{option.name}: expected a number") from None
    if kind == "list":
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise ActionError(f"{option.name}: expected a list of text values")
        return value
    if not isinstance(value, str):
        raise ActionError(f"{option.name}: expected text")
    return value


def set_options(roots: MusicRoots, values: dict[str, Any], locked: dict[str, str] | None = None) -> dict:
    config = get_config()
    staged = {}
    values = dict(values)
    if "cover_source" in values:
        source = values.pop("cover_source")
        if source not in dict(COVER_SOURCES):
            raise ActionError("cover_source: unknown choice")
        staged["ca_providers"] = _set_cover_source(source)
    for name, value in values.items():
        if name in (locked or {}):
            raise ActionError(f"{name}: {(locked or {})[name]}")
        option = Option.get("setting", name)
        if option is None:
            raise ActionError(f"unknown option: {name}")
        kind = option_kind(option)
        if kind not in _EDITABLE_KINDS:
            raise ActionError(f"{name} can't be edited here")
        value = _coerce(option, kind, value)
        if name == "move_files_to" and value:
            try:
                value = str(roots.resolve(value, must_exist=False))
            except PathError as err:
                raise ActionError(f"Destination directory: {err}") from None
        staged[name] = value
    # Saving moves files there, so it must be a folder Discern was given.
    if staged.get("move_files", config.setting["move_files"]):
        dest = staged.get("move_files_to", config.setting["move_files_to"])
        try:
            roots.resolve(dest or "", must_exist=False)
        except PathError as err:
            raise ActionError(f"Choose a destination directory inside the music folders before moving files ({err})") from None
    for name, value in staged.items():
        config.setting[name] = value
    config.sync()
    return {"saved": sorted(staged)}


# ----- file naming --------------------------------------------------------------


def naming_view() -> dict:
    setting = get_config().setting
    scripts = []
    for preset in get_file_naming_script_presets():
        scripts.append({"id": preset["id"], "title": str(preset["title"]), "script": str(preset["script"]), "preset": True})
    for sid, info in (setting["file_renaming_scripts"] or {}).items():
        scripts.append({"id": sid, "title": info.get("title") or sid, "script": info.get("script", ""), "preset": False})
    return {"active": setting["active_file_naming_script_id"], "scripts": scripts}


def set_naming(script_id: str | None, title: str | None, script: str | None) -> dict:
    """Select a naming script, saving it first when its text is given (a user script)."""
    config = get_config()
    setting = config.setting
    if script is not None:
        scripts = dict(setting["file_renaming_scripts"] or {})
        presets = {p["id"] for p in get_file_naming_script_presets()}
        if not script_id or script_id in presets:
            script_id = str(uuid.uuid4())
        info = dict(scripts.get(script_id) or {})
        info.update({"id": script_id, "title": title or info.get("title") or "My script", "script": script})
        scripts[script_id] = info
        setting["file_renaming_scripts"] = scripts
    known = {s["id"] for s in naming_view()["scripts"]}
    if script_id not in known:
        raise ActionError("unknown naming script")
    setting["active_file_naming_script_id"] = script_id
    config.sync()
    return naming_view()


def naming_preview(ids: ObjectIds, roots: MusicRoots, oids: list[str], script: str | None, limit: int = 10) -> list[dict]:
    """Where saving would put the selected files (or the first files loaded), with the given script."""
    setting = get_config().setting
    objs = ids.resolve(oids) if oids else []
    files = files_of(objs) if objs else list(workspace().files.values())
    text = script if script is not None else get_file_naming_script(setting)
    settings = setting.as_dict()
    applies = bool(settings["rename_files"] or settings["move_files"])
    if not applies:
        # Show what the script produces even while renaming is off.
        settings["rename_files"] = True
    out = []
    for f in files[:limit]:
        try:
            new = f.make_filename(f.filename, f.metadata, settings, naming_format=text)
            out.append({"old": roots.display(f.filename), "new": roots.display(new), "applies": applies})
        except Exception as err:  # noqa: BLE001 - a broken script is reported, not raised
            out.append({"old": roots.display(f.filename), "new": None, "applies": applies, "error": str(err)})
    return out
