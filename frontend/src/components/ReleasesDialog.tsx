import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { ReleaseResult, VersionInfo } from "../types";
import { Icon } from "./Icons";

interface Props {
  /** What the files to match come from: clusters, files or an album. */
  ids: string[];
  /** The album selected, if exactly one: enables "Other versions". */
  albumId: string | null;
  title: string;
  initialTab: "search" | "versions";
  onClose: () => void;
  onError: (message: string) => void;
}

function Cover({ mbid }: { mbid: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="thumb none" />;
  return (
    <img
      className="thumb"
      loading="lazy"
      alt=""
      src={`https://coverartarchive.org/release/${mbid}/front-250`}
      onError={() => setFailed(true)}
    />
  );
}

function SearchTab({ ids, onUse, onError }: { ids: string[]; onUse: (mbid: string) => Promise<void>; onError: (m: string) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReleaseResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  const search = useCallback(
    async (text?: string) => {
      setBusy(true);
      try {
        const res = await api.searchReleases(ids, text);
        setResults(res.releases);
        if (text === undefined) setQuery(res.query);
        setChosen(res.releases[0]?.mbid ?? null);
      } catch (e) {
        onError((e as Error).message);
        setResults([]);
      } finally {
        setBusy(false);
      }
    },
    [ids, onError],
  );

  useEffect(() => {
    search();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) search(query.trim());
  };

  const ranked = results?.some((r) => r.similarity !== null);

  return (
    <div className="releases">
      <form className="search-row" onSubmit={submit}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Album, artist, barcode, catalog number…" aria-label="Search MusicBrainz releases" />
        <button className="btn" type="submit" disabled={busy || !query.trim()}>
          <Icon name="lookup" size={14} /> Search
        </button>
      </form>
      {busy && <p className="hint">Searching MusicBrainz…</p>}
      {!busy && results?.length === 0 && <p className="hint">No releases found.</p>}
      {!busy && results && results.length > 0 && (
        <div className="table-wrap">
          <table className="results">
            <thead>
              <tr>
                <th />
                <th>Release</th>
                <th>Date</th>
                <th>Country</th>
                <th>Format</th>
                <th>Tracks</th>
                <th>Label / Cat. no.</th>
                <th>Barcode</th>
                <th className="num">{ranked ? "Match" : "Score"}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr
                  key={r.mbid}
                  className={chosen === r.mbid ? "chosen" : ""}
                  onClick={() => setChosen(r.mbid)}
                  onDoubleClick={() => onUse(r.mbid)}
                  aria-selected={chosen === r.mbid}
                >
                  <td>
                    <Cover mbid={r.mbid} />
                  </td>
                  <td>
                    <div className="r-title">
                      {r.title}
                      {r.disambiguation && <span className="extra"> ({r.disambiguation})</span>}
                      {r.loaded && <span className="pill">loaded</span>}
                    </div>
                    <div className="hint">
                      {r.artist}
                      {r.type ? ` · ${r.type}` : ""}
                      {r.status && r.status !== "Official" ? ` · ${r.status}` : ""}
                    </div>
                  </td>
                  <td>{r.date}</td>
                  <td>{r.country}</td>
                  <td>{r.format}</td>
                  <td>{r.tracks}</td>
                  <td>
                    {r.label}
                    {r.catnum && <div className="hint">{r.catnum}</div>}
                  </td>
                  <td>{r.barcode}</td>
                  <td className="num">{r.similarity !== null ? `${Math.round(r.similarity * 100)}%` : r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <footer className="dialog-actions">
        <span className="hint">Double-click a release, or select it and use it. The files are matched to its tracks.</span>
        <a className="btn" href={chosen ? `https://musicbrainz.org/release/${chosen}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!chosen}>
          Open on MusicBrainz
        </a>
        <button className="btn primary" disabled={!chosen} onClick={() => chosen && onUse(chosen)}>
          Use this release
        </button>
      </footer>
    </div>
  );
}

function VersionsTab({ albumId, onClose, onError }: { albumId: string; onClose: () => void; onError: (m: string) => void }) {
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    api
      .albumVersions(albumId)
      .then((res) => {
        setVersions(res.versions);
        setTotal(res.total);
      })
      .catch((e: Error) => {
        onError(e.message);
        setVersions([]);
      });
  }, [albumId, onError]);

  const switchTo = async (mbid: string) => {
    try {
      await api.switchVersion(albumId, mbid);
      onClose();
    } catch (e) {
      onError((e as Error).message);
    }
  };

  // Picard's order: versions with as many tracks as the album first, then preferred countries/formats.
  // Headings only help when the list really has both kinds.
  const grouped = !!versions && versions.some((v) => v.same_tracks) && versions.some((v) => !v.same_tracks);
  let lastGroup = "";
  return (
    <div className="releases">
      {!versions && <p className="hint">Getting the versions from MusicBrainz…</p>}
      {versions && versions.length === 0 && <p className="hint">No other versions.</p>}
      {versions && versions.length > 0 && (
        <div className="table-wrap">
          <table className="results">
            <thead>
              <tr>
                <th />
                <th>Tracks</th>
                <th>Year</th>
                <th>Country</th>
                <th>Format</th>
                <th>Label</th>
                <th>Cat. no.</th>
                <th>Barcode</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => {
                const group = v.same_tracks ? "Same number of tracks as your files" : "Other track counts";
                const heading = grouped && group !== lastGroup;
                lastGroup = group;
                return [
                  heading && (
                    <tr key={`${v.mbid}-h`} className="group-row">
                      <td colSpan={8}>{group}</td>
                    </tr>
                  ),
                  <tr
                    key={v.mbid}
                    className={`${chosen === v.mbid ? "chosen" : ""}${v.current ? " current" : ""}`}
                    onClick={() => setChosen(v.mbid)}
                    onDoubleClick={() => !v.current && switchTo(v.mbid)}
                    title={v.extra}
                  >
                    <td>
                      <Cover mbid={v.mbid} />
                    </td>
                    <td>{v.tracks}</td>
                    <td>{v.year}</td>
                    <td>{v.country}</td>
                    <td>{v.format}</td>
                    <td>{v.label}</td>
                    <td>{v.catnum}</td>
                    <td>
                      {v.barcode}
                      {v.disambiguation && <div className="hint">{v.disambiguation}</div>}
                      {v.current && <span className="pill">current</span>}
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      <footer className="dialog-actions">
        <span className="hint">{total && versions && total > versions.length ? `Showing ${versions.length} of ${total} releases.` : "The files are matched again to the tracks of the version you pick."}</span>
        <a className="btn" href={chosen ? `https://musicbrainz.org/release/${chosen}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!chosen}>
          Open on MusicBrainz
        </a>
        <button className="btn primary" disabled={!chosen || versions?.find((v) => v.mbid === chosen)?.current} onClick={() => chosen && switchTo(chosen)}>
          Switch to this version
        </button>
      </footer>
    </div>
  );
}

export function ReleasesDialog({ ids, albumId, title, initialTab, onClose, onError }: Props) {
  const [tab, setTab] = useState<"search" | "versions">(albumId ? initialTab : "search");

  const use = async (mbid: string) => {
    try {
      await api.useRelease(ids, mbid);
      onClose();
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="releases-title">
        <header>
          <h2 id="releases-title" title={title}>
            Releases
          </h2>
          <nav className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "search"} className={tab === "search" ? "active" : ""} onClick={() => setTab("search")}>
              Search
            </button>
            {albumId && (
              <button role="tab" aria-selected={tab === "versions"} className={tab === "versions" ? "active" : ""} onClick={() => setTab("versions")}>
                Other versions
              </button>
            )}
          </nav>
          <span className="hint dialog-subject">{title}</span>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="remove" />
          </button>
        </header>
        <div className="modal-body flush">
          {tab === "search" && <SearchTab ids={ids} onUse={use} onError={onError} />}
          {tab === "versions" && albumId && <VersionsTab albumId={albumId} onClose={onClose} onError={onError} />}
        </div>
      </div>
    </div>
  );
}
