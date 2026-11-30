"""Paths from the browser must stay inside the music folders."""

import os

import pytest

from discern.paths import MusicRoots, PathError


@pytest.fixture
def music(tmp_path):
    root = tmp_path / "music"
    (root / "Artist" / "Album").mkdir(parents=True)
    (root / "Artist" / "Album" / "01.flac").write_bytes(b"")
    (root / "Artist" / "cover.jpg").write_bytes(b"")
    (root / ".hidden").mkdir()
    (tmp_path / "secret").mkdir()
    return root


def test_inside_is_allowed(music):
    roots = MusicRoots([music])
    assert roots.resolve(str(music / "Artist")) == (music / "Artist").resolve()


@pytest.mark.parametrize("rel", ["../secret", "Artist/../../secret", "/etc"])
def test_outside_is_refused(music, rel):
    roots = MusicRoots([music])
    path = rel if rel.startswith("/") else str(music / rel)
    with pytest.raises(PathError):
        roots.resolve(path)


def test_symlink_out_is_refused(music, tmp_path):
    os.symlink(tmp_path / "secret", music / "escape")
    with pytest.raises(PathError):
        MusicRoots([music]).resolve(str(music / "escape"))


def test_relative_and_missing_are_refused(music):
    roots = MusicRoots([music])
    with pytest.raises(PathError):
        roots.resolve("Artist")
    with pytest.raises(PathError):
        roots.resolve(str(music / "nope"))
    assert roots.resolve(str(music / "new" / "dir"), must_exist=False).name == "dir"


def test_listing_shows_folders_and_audio_only(music):
    roots = MusicRoots([music])
    top = roots.listing(None, [".flac"])
    assert [e["path"] for e in top["entries"]] == [str(music.resolve())]
    artist = roots.listing(str(music / "Artist"), [".flac"])
    assert [(e["name"], e["dir"]) for e in artist["entries"]] == [("Album", True)]
    album = roots.listing(str(music / "Artist" / "Album"), [".FLAC"])
    assert [(e["name"], e["audio"]) for e in album["entries"]] == [("01.flac", True)]
    assert roots.listing(str(music), [])["parent"] is None
    assert artist["parent"] == str(music.resolve())


def test_display_is_relative_to_the_music_folder(music):
    roots = MusicRoots([music])
    assert roots.display(str(music.resolve() / "Artist" / "x.mp3")) == "music/Artist/x.mp3"
    assert roots.display("/elsewhere/x.mp3") == "/elsewhere/x.mp3"
