import type { FileInfo, State } from "./types";

export type RowKind = "unclustered" | "clusters" | "cluster" | "file" | "album" | "track" | "unmatched";

export interface Row {
  key: string;
  /** The Picard object this row stands for, sent to the server; null for pure grouping rows. */
  id: string | null;
  kind: RowKind;
  depth: number;
  title: string;
  extra?: string;
  length: number | null;
  artist: string;
  expandable: boolean;
  expanded: boolean;
  /** Where files dropped on this row go (an object id), or null when it isn't a drop target. */
  dropTarget: string | null;
  file?: FileInfo;
  /** Files matched to a track, for its match indicator. */
  matched?: FileInfo[];
  errors?: string[];
  muted?: boolean;
}

export function formatLength(ms: number | null | undefined): string {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const DEFAULT_OPEN = new Set(["unclustered", "clusters"]);

export function isExpanded(toggled: Set<string>, key: string): boolean {
  // Rows open by default flip closed when toggled, and the other way round.
  return DEFAULT_OPEN.has(key) !== toggled.has(key);
}

function fileRow(f: FileInfo, depth: number, parentKey: string, dropTarget: string | null): Row {
  return {
    key: `${parentKey}/${f.id}`,
    id: f.id,
    kind: "file",
    depth,
    title: f.title,
    length: f.length,
    artist: f.artist,
    expandable: false,
    expanded: false,
    dropTarget,
    file: f,
    errors: f.errors,
  };
}

export function leftRows(state: State, toggled: Set<string>): Row[] {
  const rows: Row[] = [];
  const unOpen = isExpanded(toggled, "unclustered");
  rows.push({
    key: "unclustered",
    id: "unclustered",
    kind: "unclustered",
    depth: 0,
    title: "Unclustered Files",
    extra: `(${state.unclustered.length})`,
    length: null,
    artist: "",
    expandable: state.unclustered.length > 0,
    expanded: unOpen,
    dropTarget: "unclustered",
  });
  if (unOpen) {
    for (const fid of state.unclustered) {
      const f = state.files[fid];
      if (f) rows.push(fileRow(f, 1, "unclustered", "unclustered"));
    }
  }
  const clOpen = isExpanded(toggled, "clusters");
  rows.push({
    key: "clusters",
    id: null,
    kind: "clusters",
    depth: 0,
    title: "Clusters",
    extra: `(${state.clusters.length})`,
    length: null,
    artist: "",
    expandable: state.clusters.length > 0,
    expanded: clOpen,
    dropTarget: "clusters",
  });
  if (clOpen) {
    for (const c of state.clusters) {
      const open = isExpanded(toggled, c.id);
      const length = c.files.reduce((sum, fid) => sum + (state.files[fid]?.length ?? 0), 0);
      rows.push({
        key: c.id,
        id: c.id,
        kind: "cluster",
        depth: 1,
        title: c.title || "[no album]",
        extra: `(${c.files.length})`,
        length,
        artist: c.artist,
        expandable: c.files.length > 0,
        expanded: open,
        dropTarget: c.id,
      });
      if (open) {
        for (const fid of c.files) {
          const f = state.files[fid];
          if (f) rows.push(fileRow(f, 2, c.id, c.id));
        }
      }
    }
  }
  return rows;
}

export function rightRows(state: State, toggled: Set<string>): Row[] {
  const rows: Row[] = [];
  for (const a of state.albums) {
    const open = isExpanded(toggled, a.id);
    const changed = a.tracks.some((t) => t.files.some((fid) => state.files[fid]?.state === "changed"));
    const length = a.tracks.reduce((sum, t) => sum + t.length, 0);
    const counts = a.loaded ? `(${a.matched}/${a.tracks.length}${a.unmatched.length ? `; ${a.unmatched.length} unmatched` : ""})${changed ? " *" : ""}` : "[loading…]";
    rows.push({
      key: a.id,
      id: a.id,
      kind: "album",
      depth: 0,
      title: a.title,
      extra: counts,
      length: length || null,
      artist: a.artist,
      expandable: a.loaded,
      expanded: open,
      dropTarget: a.id,
      errors: a.errors,
    });
    if (!open) continue;
    const multiDisc = new Set(a.tracks.map((t) => t.disc)).size > 1;
    for (const t of a.tracks) {
      const files = t.files.map((fid) => state.files[fid]).filter(Boolean) as FileInfo[];
      const key = `${a.id}/${t.id}`;
      const tOpen = files.length > 1 && isExpanded(toggled, key);
      rows.push({
        key,
        id: t.id,
        kind: "track",
        depth: 1,
        title: `${multiDisc && t.disc ? `${t.disc}-` : ""}${t.number}. ${t.title}`,
        length: t.length,
        artist: t.artist,
        expandable: files.length > 1,
        expanded: tOpen,
        dropTarget: t.id,
        matched: files,
        muted: files.length === 0,
        errors: files.flatMap((f) => f.errors),
      });
      if (tOpen) for (const f of files) rows.push(fileRow(f, 2, key, t.id));
    }
    if (a.unmatched.length) {
      const key = `${a.id}/unmatched`;
      const uOpen = isExpanded(toggled, key);
      rows.push({
        key,
        id: null,
        kind: "unmatched",
        depth: 1,
        title: "Unmatched Files",
        extra: `(${a.unmatched.length})`,
        length: null,
        artist: "",
        expandable: true,
        expanded: uOpen,
        dropTarget: a.id,
      });
      if (uOpen) {
        for (const fid of a.unmatched) {
          const f = state.files[fid];
          if (f) rows.push(fileRow(f, 2, key, a.id));
        }
      }
    }
  }
  return rows;
}
