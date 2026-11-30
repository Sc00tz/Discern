import type { FileInfo, State } from "./types";

export type Sort = { key: string; desc: boolean } | null;

// Picard's match levels (picard/ui/match_icons.py): 6 levels, the top one only for a perfect match.
const LOW_THRESHOLD = 0.5625;
const STEP = (1 - LOW_THRESHOLD) / 4;
export const TOP_LEVEL = 5;
export const MATCH_NAMES = ["Bad match", "Poor match", "Ok match", "Good match", "Great match", "Excellent match"];

export function matchLevel(similarity: number): number {
  if (similarity >= 1) return TOP_LEVEL;
  if (similarity < LOW_THRESHOLD) return 0;
  return Math.min(4, 1 + Math.floor((similarity - LOW_THRESHOLD) / STEP));
}

/** The Match column: for an album the share of its tracks with a file, else the best file's similarity. */
export function matchValue(row: { kind: string; matched?: FileInfo[]; file?: FileInfo; inTrack?: boolean; albumMatch?: number }): number | null {
  if (row.kind === "album") return row.albumMatch ?? null;
  if (row.kind === "track") return row.matched?.length ? Math.max(...row.matched.map((f) => f.similarity)) : null;
  if (row.kind === "file" && row.inTrack && row.file) return row.file.similarity;
  return null;
}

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
  /** Values of the extra columns, by column key (see the server's COLUMNS). */
  cols: Record<string, string>;
  /** A file shown under a track: matched, so it gets a match icon. */
  inTrack?: boolean;
  /** For an album: the share of its tracks that have a file. */
  albumMatch?: number;
}

const UNITS: Record<string, number> = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 };

/** A comparable value: numbers for lengths, sizes and bitrates, text for the rest. */
function sortValue(key: string, title: string, length: number | null, cols: Record<string, string>): string | number {
  if (key === "title") return title;
  if (key === "~length") return length ?? 0;
  if (key === "~match") return parseFloat(cols["~match"] ?? "") || 0;
  const text = cols[key] ?? "";
  if (key === "~filesize") {
    const m = text.match(/^([\d.]+)\s*(\w+)/);
    return m ? parseFloat(m[1]) * (UNITS[m[2]] ?? 1) : 0;
  }
  if (key === "~bitrate" || key === "covercount") return parseFloat(text) || 0;
  return text;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Sort ``items`` by the column ``sort`` names, keeping the original order without one. */
export function sortBy<T>(items: T[], sort: Sort, get: (item: T) => [string, number | null, Record<string, string>]): T[] {
  if (!sort) return items;
  const keyed = items.map((item, i) => {
    const [title, length, cols] = get(item);
    return { item, i, v: sortValue(sort.key, title, length, cols) };
  });
  keyed.sort((a, b) => {
    let c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : collator.compare(String(a.v), String(b.v));
    // Empty values go last whichever way the column is sorted.
    if (a.v === "" && b.v !== "") return 1;
    if (b.v === "" && a.v !== "") return -1;
    if (sort.desc) c = -c;
    return c || a.i - b.i;
  });
  return keyed.map((k) => k.item);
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

function fileRow(f: FileInfo, depth: number, parentKey: string, dropTarget: string | null, inTrack = false): Row {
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
    cols: inTrack ? { ...(f.cols ?? {}), "~match": String(f.similarity) } : f.cols ?? {},
    inTrack,
  };
}

const fileKey = (f: FileInfo): [string, number | null, Record<string, string>] => [f.title, f.length, f.cols ?? {}];

function filesOf(state: State, ids: string[], sort: Sort): FileInfo[] {
  const files = ids.map((id) => state.files[id]).filter(Boolean) as FileInfo[];
  return sortBy(files, sort, fileKey);
}

export function leftRows(state: State, toggled: Set<string>, sort: Sort = null): Row[] {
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
    cols: {},
  });
  if (unOpen) {
    for (const f of filesOf(state, state.unclustered, sort)) rows.push(fileRow(f, 1, "unclustered", "unclustered"));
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
    cols: {},
  });
  if (clOpen) {
    const clusterLength = (c: State["clusters"][number]) => c.files.reduce((sum, fid) => sum + (state.files[fid]?.length ?? 0), 0);
    for (const c of sortBy(state.clusters, sort, (c) => [c.title, clusterLength(c), c.cols ?? {}])) {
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
        cols: c.cols ?? {},
      });
      if (open) {
        for (const f of filesOf(state, c.files, sort)) rows.push(fileRow(f, 2, c.id, c.id));
      }
    }
  }
  return rows;
}

export function rightRows(state: State, toggled: Set<string>, sort: Sort = null): Row[] {
  const rows: Row[] = [];
  const albumLength = (a: State["albums"][number]) => a.tracks.reduce((sum, t) => sum + t.length, 0);
  const albumCols = (a: State["albums"][number]) => ({ ...(a.cols ?? {}), "~match": a.tracks.length ? String(a.matched / a.tracks.length) : "" });
  for (const a of sortBy(state.albums, sort, (a) => [a.title, albumLength(a), albumCols(a)])) {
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
      cols: { ...(a.cols ?? {}), "~match": a.tracks.length ? String(a.matched / a.tracks.length) : "" },
      albumMatch: a.tracks.length ? a.matched / a.tracks.length : undefined,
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
        cols: { ...(t.cols ?? {}), "~match": files.length ? String(Math.max(...files.map((f) => f.similarity))) : "" },
      });
      if (tOpen) for (const f of files) rows.push(fileRow(f, 2, key, t.id, true));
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
        cols: {},
      });
      if (uOpen) {
        for (const f of filesOf(state, a.unmatched, sort)) rows.push(fileRow(f, 2, key, a.id));
      }
    }
  }
  return rows;
}
