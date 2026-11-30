import { useEffect, useState } from "react";
import { api } from "../api";
import type { FsListing } from "../types";
import { Icon } from "./Icons";

interface Props {
  onAdd: (paths: string[]) => Promise<void>;
  onClose: () => void;
}

export function BrowseDialog({ onAdd, onClose }: Props) {
  const [listing, setListing] = useState<FsListing | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const open = (path: string | null) => {
    setError(null);
    api
      .fs(path)
      .then((l) => {
        setListing(l);
        setChecked(new Set());
      })
      .catch((e: Error) => setError(e.message));
  };

  useEffect(() => open(null), []);

  const toggle = (path: string) => {
    const next = new Set(checked);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setChecked(next);
  };

  const add = (paths: string[]) => {
    // Close straight away: reading big or network folders can take a while, and the
    // status bar shows the progress.
    onAdd(paths);
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="browse-title">
        <header>
          <h2 id="browse-title">Add files</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="remove" />
          </button>
        </header>
        <div className="browse-path">
          <button className="btn" disabled={!listing?.path} onClick={() => open(listing?.parent ?? null)} title="Up one folder">
            <Icon name="up" size={14} /> Up
          </button>
          <code>{listing?.path ?? "Music folders"}</code>
        </div>
        {error && <p className="error-text">{error}</p>}
        <ul className="browse-list">
          {listing?.entries.map((e) => (
            <li key={e.path}>
              {listing.path !== null && (
                <input type="checkbox" aria-label={`Select ${e.name}`} checked={checked.has(e.path)} onChange={() => toggle(e.path)} />
              )}
              {e.dir ? (
                <button className="link-btn" onClick={() => open(e.path)}>
                  <Icon name="folder" size={14} /> {e.name}
                </button>
              ) : (
                <span className="file-entry" onClick={() => toggle(e.path)}>
                  <Icon name="note" size={14} /> {e.name}
                </span>
              )}
            </li>
          ))}
          {listing && listing.entries.length === 0 && <li className="empty">No folders or audio files here.</li>}
        </ul>
        <footer>
          <span className="hint">Folders are added with everything in them.</span>
          <button className="btn" disabled={!listing?.path} onClick={() => listing?.path && add([listing.path])}>
            Add this folder
          </button>
          <button className="btn primary" disabled={checked.size === 0} onClick={() => add([...checked])}>
            Add {checked.size || ""} selected
          </button>
        </footer>
      </div>
    </div>
  );
}
