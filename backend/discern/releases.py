"""Choosing a release by hand: Picard's "Search for similar albums" and "Other versions".

Searches and version lists are answered by MusicBrainz later, through Picard's
web service. The functions that start them run on the Qt thread and return a
:class:`concurrent.futures.Future` that the callback completes; the web thread
waits on it.
"""

from __future__ import annotations

import concurrent.futures
from typing import Any

from picard.album import Album, NatAlbum
from picard.cluster import Cluster
from picard.config import get_config
from picard.file import File
from picard.releasegroup import alternative_versions
from picard.services import services
from picard.workspace import workspace

from .model import ActionError, ObjectIds, files_of


def _artist_credit(node: dict) -> str:
    parts = []
    for credit in node.get("artist-credit") or []:
        parts.append(credit.get("name") or (credit.get("artist") or {}).get("name") or "")
        parts.append(credit.get("joinphrase") or "")
    return "".join(parts)


def _describe_release(node: dict, similarity: float | None) -> dict:
    """The columns of Picard's album search dialog, read from a MusicBrainz release search result."""
    rg = node.get("release-group") or {}
    media = node.get("media") or []
    labels = node.get("label-info") or []
    formats = [m.get("format") or "?" for m in media]
    return {
        "mbid": node.get("id"),
        "title": node.get("title", ""),
        "artist": _artist_credit(node),
        "date": node.get("date", ""),
        "country": node.get("country", ""),
        "format": " + ".join(f"{formats.count(f)}×{f}" if formats.count(f) > 1 else f for f in dict.fromkeys(formats)),
        "tracks": " + ".join(str(m.get("track-count", "?")) for m in media) or str(node.get("track-count", "")),
        "label": ", ".join(dict.fromkeys((li.get("label") or {}).get("name", "") for li in labels if li.get("label"))),
        "catnum": ", ".join(dict.fromkeys(li.get("catalog-number", "") for li in labels if li.get("catalog-number"))),
        "barcode": node.get("barcode") or "",
        "type": " + ".join([rg.get("primary-type") or "", *(rg.get("secondary-types") or [])]).strip(" +"),
        "status": node.get("status", ""),
        "disambiguation": node.get("disambiguation", ""),
        "score": node.get("score"),
        "similarity": None if similarity is None else round(similarity, 3),
    }


def _target(ids: ObjectIds, oids: list[str]) -> tuple[list[File], Cluster | None, Album | None]:
    objs = ids.resolve(oids)
    files = [f for f in files_of(objs) if isinstance(f, File)]
    clusters = [o for o in objs if isinstance(o, Cluster) and o.can_edit_tags]
    albums = [o for o in objs if isinstance(o, Album) and not isinstance(o, NatAlbum)]
    return files, (clusters[0] if len(objs) == 1 and clusters else None), (albums[0] if len(objs) == 1 and albums else None)


def default_query(ids: ObjectIds, oids: list[str]) -> str:
    """What the search box starts with: the album title and artist of the selection."""
    objs = ids.resolve(oids)
    for obj in objs:
        md = obj.metadata
        album, artist = md["album"], md["albumartist"] or md["artist"]
        if album:
            return f"{album} {artist}".strip()
    return ""


def search(ids: ObjectIds, oids: list[str], query: str | None) -> concurrent.futures.Future:
    """Search MusicBrainz releases for the selection, or for ``query`` when given.

    Results for a cluster are ranked by Picard's own matching (the score its
    lookup uses); others keep MusicBrainz's search order.
    """
    files, cluster, _album = _target(ids, oids) if oids else ([], None, None)
    config = get_config()
    result: concurrent.futures.Future = concurrent.futures.Future()

    def replied(document: Any, http: Any, error: Any) -> None:
        if error:
            try:
                reason = http.errorString()
            except AttributeError:
                reason = str(error)
            result.set_exception(ActionError(f"MusicBrainz search failed: {reason}"))
            return
        releases = (document or {}).get("releases") or []
        if cluster is not None and query is None:
            ranked, _best = cluster.rank_release_candidates(releases)
            rows = [_describe_release(m.release, m.similarity) for m in ranked if m.release]
        else:
            rows = [_describe_release(r, None) for r in releases]
        loaded = set(workspace().albums)
        for row in rows:
            row["loaded"] = row["mbid"] in loaded
        result.set_result({"releases": rows, "files": len(files)})

    mb = services().mb_api
    if query is None and cluster is not None:
        # The same request as Picard's cluster lookup.
        md = cluster.metadata
        mb.find_releases(
            replied,
            artist=md["albumartist"],
            release=md["album"],
            tracks=str(len(cluster.files)),
            limit=config.setting["query_limit"],
        )
    else:
        text = query if query is not None else default_query(ids, oids)
        if not text.strip():
            raise ActionError("type something to search for")
        mb.find_releases(replied, query=text, search=True, limit=config.setting["query_limit"])
    return result


def use_release(ids: ObjectIds, oids: list[str], mbid: str) -> dict:
    """Load release ``mbid`` and match the selected files to it.

    When the selection is an album, its files move to the new release and the
    album it leaves, now empty, is removed, as when switching versions.
    """
    files, _cluster, album = _target(ids, oids)
    if not files:
        raise ActionError("the selection has no files to match")
    w = workspace()
    w.move_files_to_album(files, albumid=mbid)
    if album is not None and album.id != mbid and not any(True for _ in album.iterfiles()):
        w.remove_album(album)
    return {"files": len(files)}


def versions(ids: ObjectIds, oid: str) -> concurrent.futures.Future:
    """The other releases of an album's release group, as Picard's "Other versions" menu lists them."""
    album = ids.get(oid)
    if not isinstance(album, Album) or isinstance(album, NatAlbum):
        raise ActionError("select an album")
    rg = album.release_group
    if rg is None:
        raise ActionError("the album hasn't finished loading")
    result: concurrent.futures.Future = concurrent.futures.Future()

    def ready() -> None:
        if rg.load_error:
            result.set_exception(ActionError(f"couldn't get the versions: {rg.load_error}"))
            return
        out = []
        for group, v in alternative_versions(album):
            trackmatch, countrymatch, formatmatch = group
            out.append({
                "mbid": v["id"],
                "name": v["name"],
                "extra": v.get("extra", ""),
                "year": v["year"],
                "country": v["country"],
                "format": v["format"],
                "tracks": v["tracks"],
                "label": v["label"],
                "catnum": v["catnum"],
                "barcode": v["barcode"],
                "packaging": v["packaging"],
                "disambiguation": v["disambiguation"],
                "same_tracks": trackmatch == 0,
                "preferred": countrymatch == 0 and formatmatch == 0,
                "current": v["id"] == album.id,
            })
        result.set_result({"versions": out, "total": rg.versions_count})

    if rg.loaded:
        ready()
    else:
        rg.load_versions(ready)
    return result


def switch_version(ids: ObjectIds, oid: str, mbid: str) -> dict:
    album = ids.get(oid)
    if not isinstance(album, Album) or isinstance(album, NatAlbum) or album.release_group is None:
        raise ActionError("select a loaded album")
    if not any(v["id"] == mbid for v in album.release_group.versions):
        raise ActionError("that release isn't a version of this album")
    if album.has_critical_tasks():
        raise ActionError("the album is still loading")
    album.switch_release_version(mbid)
    return {"switched": mbid}
