import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent } from "react";
import { api, watchRevisions, type Action } from "./api";
import { BrowseDialog } from "./components/BrowseDialog";
import { ContextMenu, type MenuEntry } from "./components/ContextMenu";
import { Icon } from "./components/Icons";
import { MetadataPanel } from "./components/MetadataPanel";
import { OptionsDialog } from "./components/OptionsDialog";
import { ReleasesDialog } from "./components/ReleasesDialog";
import { Tree } from "./components/Tree";
import { clamp, DEFAULT_LAYOUT, startDrag, useLayout, type PaneView } from "./layout";
import { leftRows, rightRows, type Row } from "./tree";
import type { ColumnInfo, MetadataView, State } from "./types";

// Length is always available; the server sends the rest of the columns it knows.
const LENGTH_COLUMN: ColumnInfo = { key: "~length", title: "Length", align: "right", group: "Track" };
// Worked out in the browser from the match data it already has.
const MATCH_COLUMN: ColumnInfo = { key: "~match", title: "Match", align: "left", group: "Track" };
const LOCAL_COLUMNS = new Set(["~length", "~match"]);

type Pane = "left" | "right";

interface Selection {
  pane: Pane;
  ids: string[];
}

function knownIds(state: State): Set<string> {
  const ids = new Set<string>(["unclustered", ...Object.keys(state.files)]);
  for (const c of state.clusters) ids.add(c.id);
  for (const a of state.albums) {
    ids.add(a.id);
    for (const t of a.tracks) ids.add(t.id);
  }
  return ids;
}

export default function App() {
  const [state, setState] = useState<State | null>(null);
  const [connected, setConnected] = useState(true);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Selection>({ pane: "left", ids: [] });
  const [focus, setFocus] = useState<Pane>("left");
  const anchor = useRef<{ pane: Pane; index: number } | null>(null);
  const [meta, setMeta] = useState<MetadataView | null>(null);
  const [dialog, setDialog] = useState<"browse" | "options" | null>(null);
  const [releases, setReleases] = useState<{ ids: string[]; albumId: string | null; title: string; tab: "search" | "versions" } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null);
  const [columnsMenu, setColumnsMenu] = useState<{ x: number; y: number; pane: Pane } | null>(null);
  const [catalog, setCatalog] = useState<ColumnInfo[]>([LENGTH_COLUMN, MATCH_COLUMN]);
  const [version, setVersion] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [loadText, setLoadText] = useState("");
  const [layout, setLayout] = useLayout();
  const [adding, setAdding] = useState(0);
  // The extra columns either tree shows: the server only computes those.
  const wantedCols = useMemo(
    () => [...new Set([...layout.leftView.cols, ...layout.rightView.cols].map((c) => c.key).filter((k) => !LOCAL_COLUMNS.has(k)))].sort(),
    [layout.leftView.cols, layout.rightView.cols],
  );
  const wantedRef = useRef(wantedCols);
  wantedRef.current = wantedCols;
  const panesRef = useRef<HTMLElement>(null);
  const revision = useRef(-1);
  const fetching = useRef(false);
  const again = useRef(false);

  const showError = useCallback((message: string) => setToast(message), []);

  // Picard's warnings and errors (e.g. a missing AcoustID key) pop up once; older ones don't on page load.
  const seenSeq = useRef<number | null>(null);
  useEffect(() => {
    const msgs = state?.messages ?? [];
    const newest = msgs.length ? msgs[msgs.length - 1].seq : 0;
    if (seenSeq.current !== null) {
      const fresh = msgs.filter((m) => m.seq > (seenSeq.current ?? 0) && m.level !== "info");
      if (fresh.length) setToast(fresh[fresh.length - 1].text);
    }
    if (state) seenSeq.current = Math.max(seenSeq.current ?? 0, newest);
  }, [state]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Fetch the working set, never two requests at once; one more after if a change came in meanwhile.
  const refresh = useCallback(async () => {
    if (fetching.current) {
      again.current = true;
      return;
    }
    fetching.current = true;
    try {
      do {
        again.current = false;
        const next = await api.state(wantedRef.current);
        setState(next);
        setConnected(true);
      } while (again.current);
    } catch (e) {
      setConnected(false);
    } finally {
      fetching.current = false;
    }
  }, []);

  useEffect(() => {
    api
      .info()
      .then((info) => {
        setCatalog([LENGTH_COLUMN, MATCH_COLUMN, ...info.columns]);
        setVersion(info.version);
      })
      .catch(() => {});
  }, []);

  // Columns turned on need their values.
  const wantedKey = wantedCols.join(",");
  const firstWanted = useRef(true);
  useEffect(() => {
    if (firstWanted.current) {
      firstWanted.current = false;
      return;
    }
    refresh();
  }, [wantedKey, refresh]);

  useEffect(() => {
    refresh();
    return watchRevisions((rev) => {
      if (rev !== revision.current) {
        revision.current = rev;
        refresh();
      }
    });
  }, [refresh]);

  // Forget selected items that are gone (saved and removed, re-clustered, ...).
  const selectedKey = useMemo(() => {
    if (!state) return "";
    const known = knownIds(state);
    return sel.ids.filter((id) => known.has(id)).join(",");
  }, [state, sel]);
  // Keyed on the ids themselves, so a refresh that changes nothing keeps the same array.
  const selectedIds = useMemo(() => (selectedKey ? selectedKey.split(",") : []), [selectedKey]);
  const editIds = useMemo(() => selectedIds.filter((i) => i !== "unclustered"), [selectedIds]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const metaKey = `${selectedIds.join(",")}@${state?.revision ?? 0}`;

  useEffect(() => {
    const ids = editIds;
    if (!ids.length) {
      setMeta(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      api
        .metadata(ids)
        .then((m) => live && setMeta(m))
        .catch(() => live && setMeta(null));
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [metaKey]);

  const left = useMemo(() => (state ? leftRows(state, toggled, layout.leftView.sort) : []), [state, toggled, layout.leftView.sort]);
  const right = useMemo(() => (state ? rightRows(state, toggled, layout.rightView.sort) : []), [state, toggled, layout.rightView.sort]);
  const columnInfo = useMemo(() => Object.fromEntries(catalog.map((c) => [c.key, { title: c.title, align: c.align }])), [catalog]);

  const viewOf = (pane: Pane) => (pane === "left" ? layout.leftView : layout.rightView);
  const setView = (pane: Pane, view: PaneView) => setLayout(pane === "left" ? { leftView: view } : { rightView: view });

  /** The column chooser: every column, ticked when shown, grouped like Picard's. */
  const columnMenuItems = (pane: Pane): MenuEntry[] => {
    const view = viewOf(pane);
    const shown = new Set(view.cols.map((c) => c.key));
    const items: MenuEntry[] = [];
    const groups = [...new Set(catalog.map((c) => c.group))];
    const ordered = groups.flatMap((g) => catalog.filter((c) => c.group === g));
    let group = "";
    for (const c of ordered) {
      if (c.group !== group) {
        group = c.group;
        items.push({ heading: group });
      }
      items.push({
        label: c.title,
        checked: shown.has(c.key),
        onSelect: () => {
          const v = viewOf(pane);
          const cols = shown.has(c.key) ? v.cols.filter((x) => x.key !== c.key) : [...v.cols, { key: c.key, width: c.align === "right" ? 80 : 140 }];
          setView(pane, { ...v, cols, sort: v.sort && v.sort.key !== "title" && !cols.some((x) => x.key === v.sort!.key) ? null : v.sort });
        },
      });
    }
    items.push("separator");
    items.push({
      label: "Reset columns",
      onSelect: () => {
        setView(pane, pane === "left" ? DEFAULT_LAYOUT.leftView : DEFAULT_LAYOUT.rightView);
        setColumnsMenu(null);
      },
    });
    return items;
  };

  const toggle = (row: Row) => {
    const next = new Set(toggled);
    if (next.has(row.key)) next.delete(row.key);
    else next.add(row.key);
    setToggled(next);
  };

  const rowClick = (pane: Pane, rows: Row[]) => (row: Row, index: number, ev: MouseEvent) => {
    setFocus(pane);
    if (row.id === null) {
      if (row.expandable) toggle(row);
      return;
    }
    const multi = ev.metaKey || ev.ctrlKey;
    const samePane = sel.pane === pane;
    if (ev.shiftKey && anchor.current && anchor.current.pane === pane) {
      const [a, b] = [anchor.current.index, index].sort((x, y) => x - y);
      const ids = rows.slice(a, b + 1).flatMap((r) => (r.id ? [r.id] : []));
      setSel({ pane, ids: multi && samePane ? [...new Set([...selectedIds, ...ids])] : ids });
      return;
    }
    if (multi && samePane) {
      setSel({ pane, ids: selectedSet.has(row.id) ? selectedIds.filter((i) => i !== row.id) : [...selectedIds, row.id] });
    } else {
      setSel({ pane, ids: [row.id] });
    }
    anchor.current = { pane, index };
  };

  const dragIds = (pane: Pane) => (row: Row) => {
    if (!row.id) return [];
    if (sel.pane === pane && selectedSet.has(row.id)) return selectedIds.filter((i) => i !== "unclustered");
    return [row.id];
  };

  const run = useCallback(
    async (action: Action, opts: Parameters<typeof api.action>[1] = {}) => {
      try {
        await api.action(action, opts);
      } catch (e) {
        showError((e as Error).message);
      }
    },
    [showError],
  );

  const act = useCallback(
    (action: Action) => {
      let ids = selectedIds;
      if (action === "cluster" && ids.length === 0) ids = ["unclustered"];
      if (!ids.length) {
        showError("Select something first.");
        return;
      }
      if (action === "remove") setSel({ pane: sel.pane, ids: [] });
      run(action, { ids });
    },
    [selectedIds, run, showError, sel.pane],
  );

  const closeMenu = useCallback(() => setMenu(null), []);
  const closeColumnsMenu = useCallback(() => setColumnsMenu(null), []);

  const describe = useCallback(
    (ids: string[]) => {
      if (!state) return "";
      if (ids.length > 1) return `${ids.length} items`;
      const id = ids[0];
      const album = state.albums.find((a) => a.id === id);
      if (album) return `${album.title} — ${album.artist}`;
      const cluster = state.clusters.find((c) => c.id === id);
      if (cluster) return `${cluster.title} — ${cluster.artist}`;
      for (const a of state.albums) {
        const t = a.tracks.find((tr) => tr.id === id);
        if (t) return `${a.title} — ${a.artist}`;
      }
      return state.files[id]?.name ?? "";
    },
    [state],
  );

  /** Open the release chooser for ``ids`` (defaults to the selection). */
  const openReleases = useCallback(
    (tab: "search" | "versions", ids: string[] = editIds) => {
      if (!ids.length || !state) {
        showError("Select a cluster, an album or some files first.");
        return;
      }
      const albumId = ids.length === 1 && state.albums.some((a) => a.id === ids[0]) ? ids[0] : null;
      setReleases({ ids, albumId, title: describe(ids), tab });
    },
    [editIds, state, describe, showError],
  );

  const contextMenu = (pane: Pane) => (row: Row, _index: number, x: number, y: number) => {
    setFocus(pane);
    if (!row.id) return;
    let ids = selectedIds;
    if (!(sel.pane === pane && selectedSet.has(row.id))) {
      ids = [row.id];
      setSel({ pane, ids });
    }
    ids = ids.filter((i) => i !== "unclustered");
    const forIds = (action: Action) => () => run(action, { ids: action === "cluster" && !ids.length ? ["unclustered"] : ids });
    const isAlbum = row.kind === "album";
    const items: MenuEntry[] = [];
    if (row.kind === "unclustered") {
      items.push({ label: "Cluster", shortcut: "Ctrl+U", onSelect: () => run("cluster", { ids: ["unclustered"] }) });
    } else {
      items.push({ label: "Search for other releases…", onSelect: () => openReleases("search", ids) });
      if (isAlbum && ids.length === 1) items.push({ label: "Other versions…", onSelect: () => openReleases("versions", ids) });
      items.push("separator");
      if (row.kind === "file" || row.kind === "cluster") items.push({ label: "Cluster", shortcut: "Ctrl+U", onSelect: forIds("cluster") });
      items.push({ label: "Lookup", shortcut: "Ctrl+L", onSelect: forIds("lookup") });
      items.push({ label: "Scan", shortcut: "Ctrl+Y", onSelect: forIds("scan") });
      if (isAlbum) items.push({ label: "Refresh", onSelect: forIds("refresh") });
      items.push("separator");
      items.push({ label: "Save", shortcut: "Ctrl+S", onSelect: forIds("save") });
      items.push({ label: "Remove", shortcut: "Del", onSelect: forIds("remove") });
      if (isAlbum) {
        const mbid = state?.albums.find((a) => a.id === row.id)?.mbid;
        items.push("separator");
        items.push({ label: "Open on MusicBrainz", onSelect: () => mbid && window.open(`https://musicbrainz.org/release/${mbid}`, "_blank", "noopener") });
      }
    }
    setMenu({ x, y, items });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (dialog || releases || target.closest("input, textarea, select")) return;
      const mod = e.metaKey || e.ctrlKey;
      const map: Record<string, Action> = { s: "save", u: "cluster", l: "lookup", y: "scan" };
      if (mod && map[e.key.toLowerCase()]) {
        e.preventDefault();
        act(map[e.key.toLowerCase()]);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length) {
        e.preventDefault();
        act("remove");
      } else if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const rows = focus === "left" ? left : right;
        setSel({ pane: focus, ids: rows.flatMap((r) => (r.id && r.id !== "unclustered" ? [r.id] : [])) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, dialog, releases, selectedIds.length, focus, left, right]);

  const load = async (e: FormEvent) => {
    e.preventDefault();
    if (!loadText.trim()) return;
    await run("load", { text: loadText.trim() });
    setLoadText("");
  };

  const editTag = async (tag: string, values: string[] | null, revert = false) => {
    try {
      await api.editTag(editIds, tag, values, revert);
      setMeta(await api.metadata(editIds));
    } catch (e) {
      showError((e as Error).message);
    }
  };

  const status = state?.status;
  const lastMessage = state?.messages.length ? state.messages[state.messages.length - 1] : null;
  const has = selectedIds.length > 0;

  const addPaths = async (paths: string[]) => {
    // Picard reads every folder before the files appear, which takes a while on network drives.
    setAdding((n) => n + 1);
    try {
      await run("add", { paths });
    } finally {
      setAdding((n) => n - 1);
    }
  };

  return (
    <div className="app" style={{ "--meta-h": `${layout.metaHeight}px`, "--left-w": `${layout.leftFrac * 100}%` } as CSSProperties}>
      <header className="toolbar">
        <div className="brand" title="Discern, powered by MusicBrainz Picard">
          <img src="/favicon.svg" alt="" width={22} height={22} />
          <span>Discern</span>
        </div>
        <div className="tool-group">
          <button className="tool" onClick={() => setDialog("browse")} title="Add files or folders from your music folders">
            <Icon name="add" /> <span>Add</span>
          </button>
          <button className="tool" onClick={() => act("save")} disabled={!has} title="Save (Ctrl+S)">
            <Icon name="save" /> <span>Save</span>
          </button>
          <button className="tool" onClick={() => act("remove")} disabled={!has} title="Remove from Discern (Del); files on disk are kept">
            <Icon name="remove" /> <span>Remove</span>
          </button>
        </div>
        <div className="tool-group">
          <button className="tool" onClick={() => act("cluster")} title="Cluster (Ctrl+U)">
            <Icon name="cluster" /> <span>Cluster</span>
          </button>
          <button className="tool" onClick={() => act("lookup")} disabled={!has} title="Look up on MusicBrainz (Ctrl+L)">
            <Icon name="lookup" /> <span>Lookup</span>
          </button>
          <button className="tool" onClick={() => act("scan")} disabled={!has} title="Scan with AcoustID fingerprints (Ctrl+Y)">
            <Icon name="scan" /> <span>Scan</span>
          </button>
          <button className="tool" onClick={() => act("refresh")} disabled={!has} title="Reload album data from MusicBrainz">
            <Icon name="refresh" /> <span>Refresh</span>
          </button>
          <button className="tool" onClick={() => openReleases("search")} disabled={!editIds.length} title="Choose another release or version for the selection (also on right-click)">
            <Icon name="disc" /> <span>Releases</span>
          </button>
        </div>
        <form className="load-form" onSubmit={load}>
          <input
            value={loadText}
            onChange={(e) => setLoadText(e.target.value)}
            placeholder="MusicBrainz release link or ID"
            aria-label="Load a MusicBrainz release by link or ID"
          />
          <button className="btn" type="submit" disabled={!loadText.trim()}>
            Load
          </button>
        </form>
        <button className="tool" onClick={() => setDialog("options")} title="Options">
          <Icon name="options" /> <span>Options</span>
        </button>
      </header>

      <main className="panes" ref={panesRef}>
        <Tree
          label="Files and clusters"
          rows={left}
          selected={sel.pane === "left" ? selectedSet : new Set()}
          focused={focus === "left"}
          emptyHint="Loading…"
          onRowClick={rowClick("left", left)}
          onToggle={toggle}
          onDragIds={dragIds("left")}
          onDrop={(target, ids) => run("move", { ids, target })}
          onFocus={() => setFocus("left")}
          onContextMenu={contextMenu("left")}
          view={layout.leftView}
          defaultTitleWidth={DEFAULT_LAYOUT.leftView.title}
          columnInfo={columnInfo}
          onView={(leftView) => setLayout({ leftView })}
          onColumnsMenu={(x, y) => setColumnsMenu({ x, y, pane: "left" })}
          paneDropTarget="unclustered"
        />
        <div
          className="splitter vertical"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the panes"
          title="Drag to resize, double-click to reset"
          onPointerDown={(e) => {
            const start = layout.leftFrac;
            const width = panesRef.current?.clientWidth || window.innerWidth;
            startDrag(e, (dx) => setLayout({ leftFrac: clamp(start + dx / width, 0.15, 0.85) }));
          }}
          onDoubleClick={() => setLayout({ leftFrac: DEFAULT_LAYOUT.leftFrac })}
        />
        <Tree
          label="Albums"
          rows={right}
          selected={sel.pane === "right" ? selectedSet : new Set()}
          focused={focus === "right"}
          emptyHint="Look up clusters or files, or load a release by its MusicBrainz link, and albums appear here. Drag files onto an album or track to match them by hand."
          onRowClick={rowClick("right", right)}
          onToggle={toggle}
          onDragIds={dragIds("right")}
          onDrop={(target, ids) => run("move", { ids, target })}
          onFocus={() => setFocus("right")}
          onContextMenu={contextMenu("right")}
          view={layout.rightView}
          defaultTitleWidth={DEFAULT_LAYOUT.rightView.title}
          columnInfo={columnInfo}
          onView={(rightView) => setLayout({ rightView })}
          onColumnsMenu={(x, y) => setColumnsMenu({ x, y, pane: "right" })}
        />
      </main>

      <div
        className="splitter horizontal"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the tag panel"
        title="Drag to resize, double-click to reset"
        onPointerDown={(e) => {
          const start = layout.metaHeight;
          startDrag(e, (_dx, dy) => setLayout({ metaHeight: clamp(start - dy, 120, window.innerHeight - 220) }));
        }}
        onDoubleClick={() => setLayout({ metaHeight: DEFAULT_LAYOUT.metaHeight })}
      />
      <MetadataPanel
        view={meta}
        hasSelection={editIds.length > 0}
        onEdit={editTag}
        cols={layout.metaCols}
        defaultCols={DEFAULT_LAYOUT.metaCols}
        onCols={(metaCols) => setLayout({ metaCols })}
      />

      <footer className="statusbar" aria-live="polite">
        {!connected && <span className="error-text">Can't reach the Discern server; retrying…</span>}
        {status && (
          <>
            <span>Files: {status.files}</span>
            <span>Pending files: {status.pending_files}</span>
            <span>Pending web requests: {status.pending_requests}</span>
            {adding > 0 && <span className="busy">Adding files… (reading folders)</span>}
            {status.busy && !adding && <span className="busy">Working…</span>}
          </>
        )}
        <span className="spacer" />
        {lastMessage && (
          <span className={`status-msg ${lastMessage.level}`} title={lastMessage.text}>
            {lastMessage.text}
          </span>
        )}
        {selectedIds.length > 1 && <span>{selectedIds.length} selected</span>}
        {version && <span className="version">Discern {version}</span>}
      </footer>

      {toast && (
        <div className="toast" role="alert" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={closeMenu} />}
      {columnsMenu && <ContextMenu x={columnsMenu.x} y={columnsMenu.y} items={columnMenuItems(columnsMenu.pane)} onClose={closeColumnsMenu} />}
      {releases && (
        <ReleasesDialog
          ids={releases.ids}
          albumId={releases.albumId}
          title={releases.title}
          initialTab={releases.tab}
          onClose={() => setReleases(null)}
          onError={showError}
        />
      )}
      {dialog === "browse" && <BrowseDialog onAdd={addPaths} onClose={() => setDialog(null)} />}
      {dialog === "options" && <OptionsDialog selection={editIds} onClose={() => setDialog(null)} onError={showError} />}
    </div>
  );
}
