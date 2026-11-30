"""Keeps every path the browser sends inside the configured music folders."""

from __future__ import annotations

import os
from collections.abc import Iterable
from pathlib import Path


class PathError(ValueError):
    """A path outside the music folders, or one that doesn't exist."""


class MusicRoots:
    def __init__(self, roots: Iterable[Path]):
        self.roots = tuple(Path(r).resolve() for r in roots)

    def resolve(self, path: str, must_exist: bool = True) -> Path:
        """An absolute, symlink-free path inside one of the roots, or PathError."""
        if not path:
            raise PathError("no path given")
        candidate = Path(path)
        if not candidate.is_absolute():
            raise PathError(f"not an absolute path: {path}")
        resolved = candidate.resolve(strict=False)
        if not any(resolved == root or resolved.is_relative_to(root) for root in self.roots):
            raise PathError(f"outside the music folders: {path}")
        if must_exist and not resolved.exists():
            raise PathError(f"no such file or folder: {path}")
        return resolved

    def display(self, path: str) -> str:
        """``path`` as the user knows it: relative to its music folder, starting with that folder's name."""
        p = Path(path)
        for root in self.roots:
            if p == root or p.is_relative_to(root):
                return str(Path(root.name) / p.relative_to(root))
        return path

    def listing(self, path: str | None, audio_extensions: Iterable[str]) -> dict:
        """The folders and audio files in ``path``; the roots themselves when no path is given."""
        exts = {e.lower() for e in audio_extensions}
        if not path:
            return {
                "path": None,
                "parent": None,
                "entries": [{"name": str(r), "path": str(r), "dir": True, "audio": False} for r in self.roots],
            }
        folder = self.resolve(path)
        if not folder.is_dir():
            raise PathError(f"not a folder: {path}")
        entries = []
        with os.scandir(folder) as it:
            for entry in it:
                if entry.name.startswith("."):
                    continue
                try:
                    is_dir = entry.is_dir()
                except OSError:
                    continue
                audio = not is_dir and os.path.splitext(entry.name)[1].lower() in exts
                if is_dir or audio:
                    entries.append({"name": entry.name, "path": str(folder / entry.name), "dir": is_dir, "audio": audio})
        entries.sort(key=lambda e: (not e["dir"], e["name"].lower()))
        parent = None if folder in self.roots else str(folder.parent)
        return {"path": str(folder), "parent": parent, "entries": entries}
