import { useState, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import type { FileInfo } from "../types";
import type { ColumnSpec, PaneView } from "../layout";
import { formatLength, MATCH_NAMES, matchLevel, matchValue, TOP_LEVEL, type Row } from "../tree";
import { ColumnHandle } from "./ColumnHandle";
import { Icon } from "./Icons";

const ICONS: Record<Row["kind"], string> = {
  unclustered: "folder",
  clusters: "folder",
  cluster: "stack",
  file: "note",
  album: "disc",
  track: "note",
  unmatched: "folder",
};

export const DRAG_TYPE = "application/x-discern-ids";

const ICON_BASE = "/picard-icons";

/** Picard's status icon for a file: saved, pending, or how well it matches its track. */
function fileIcon(f: FileInfo, inTrack: boolean): { src: string; title: string } | null {
  if (f.state === "error") return null;
  if (!inTrack) return f.state === "pending" ? { src: `${ICON_BASE}/file-pending.png`, title: "Pending" } : { src: `${ICON_BASE}/file.png`, title: "File" };
  if (f.state === "normal") return { src: `${ICON_BASE}/track-saved.png`, title: "Track saved" };
  const level = matchLevel(f.similarity);
  const pct = ` (${Math.round(f.similarity * 100)}%)`;
  if (f.state === "pending") return { src: `${ICON_BASE}/match-pending-${level}.png`, title: `Pending${pct}` };
  return { src: `${ICON_BASE}/match-${level}.png`, title: `${MATCH_NAMES[level]}${pct}` };
}

function StatusIcon({ row }: { row: Row }) {
  let icon: { src: string; title: string } | null = null;
  if (row.kind === "track") {
    const files = row.matched ?? [];
    if (!files.length) icon = { src: `${ICON_BASE}/track-audio.png`, title: "No file matched" };
    else {
      // Several files on one track: show the worst one, as that's the one to look at.
      const worst = files.reduce((a, b) => (b.similarity < a.similarity ? b : a));
      icon = fileIcon(worst, true);
      if (icon && files.length > 1) icon = { ...icon, title: `${icon.title}, ${files.length} files` };
    }
  } else if (row.kind === "file" && row.file) {
    if (row.file.state === "error") return <Icon name="warn" size={14} className="badge err" />;
    icon = fileIcon(row.file, !!row.inTrack);
  }
  if (!icon) return <Icon name={ICONS[row.kind]} size={14} className="kind-icon" />;
  return <img className="status-icon" src={icon.src} alt={icon.title} title={icon.title} width={14} height={14} />;
}

/** Picard tints a matched row red, stronger for a worse match; a perfect match isn't tinted. */
function tint(row: Row): number {
  const sim = row.kind === "track" && row.matched?.length ? Math.min(...row.matched.map((f) => f.similarity)) : row.kind === "file" && row.inTrack && row.file ? row.file.similarity : null;
  if (sim === null) return 0;
  return (TOP_LEVEL - matchLevel(sim)) / TOP_LEVEL;
}

function MatchCell({ row }: { row: Row }) {
  const value = matchValue(row);
  if (value === null) return null;
  const level = matchLevel(value);
  const label = row.kind === "album" ? `${Math.round(value * 100)}% of tracks matched` : `${MATCH_NAMES[level]} (${Math.round(value * 100)}%)`;
  return (
    <span className="match-cell" title={label}>
      <img src={`${ICON_BASE}/match-${level}.png`} alt="" width={12} height={12} />
      {Math.round(value * 100)}%
    </span>
  );
}

interface Props {
  label: string;
  rows: Row[];
  selected: Set<string>;
  focused: boolean;
  emptyHint: string;
  onRowClick: (row: Row, index: number, ev: MouseEvent) => void;
  onToggle: (row: Row) => void;
  onDragIds: (row: Row) => string[];
  onDrop: (target: string, ids: string[]) => void;
  onFocus: () => void;
  onContextMenu: (row: Row, index: number, x: number, y: number) => void;
  /** The columns shown, their widths and the sort order. */
  view: PaneView;
  defaultTitleWidth: number;
  /** Column titles and alignment, by key. */
  columnInfo: Record<string, { title: string; align: "left" | "right" }>;
  onView: (view: PaneView) => void;
  /** Open the menu to choose the columns, at the given screen position. */
  onColumnsMenu: (x: number, y: number) => void;
  /** Where files dropped on the pane's empty space go, if anywhere. */
  paneDropTarget?: string;
}

/** The text of one cell. */
function cellText(row: Row, key: string): string {
  if (key === "~length") return formatLength(row.length);
  if (key === "artist" && row.artist) return row.artist;
  return row.cols[key] ?? "";
}

export function Tree(props: Props) {
  const { label, rows, selected, focused, emptyHint, onRowClick, onToggle, onDragIds, onDrop, onFocus, onContextMenu, view, defaultTitleWidth, columnInfo, onView, onColumnsMenu, paneDropTarget } = props;
  const cols: ColumnSpec[] = view.cols;
  const template = [`${view.title}px`, ...cols.map((c, i) => (i === cols.length - 1 ? `minmax(${c.width}px, 1fr)` : `${c.width}px`))].join(" ");
  const setWidth = (key: string, width: number) => onView({ ...view, cols: cols.map((c) => (c.key === key ? { ...c, width } : c)) });
  // Click a header: sort up, then down, then back to the original order.
  const sortOn = (key: string) => {
    const s = view.sort;
    const next = !s || s.key !== key ? { key, desc: false } : !s.desc ? { key, desc: true } : null;
    onView({ ...view, sort: next });
  };
  const arrow = (key: string) => (view.sort?.key === key ? (view.sort.desc ? " ▾" : " ▴") : "");
  const headerMenu = (e: MouseEvent) => {
    e.preventDefault();
    onColumnsMenu(e.clientX, e.clientY);
  };
  const [dropKey, setDropKey] = useState<string | null>(null);

  const dragStart = (row: Row, ev: DragEvent) => {
    const ids = onDragIds(row);
    if (!ids.length) {
      ev.preventDefault();
      return;
    }
    ev.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
    ev.dataTransfer.effectAllowed = "move";
  };

  const dragOver = (row: Row, ev: DragEvent) => {
    if (!row.dropTarget || !ev.dataTransfer.types.includes(DRAG_TYPE)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "move";
    if (dropKey !== row.key) setDropKey(row.key);
  };

  const drop = (row: Row, ev: DragEvent) => {
    setDropKey(null);
    const raw = ev.dataTransfer.getData(DRAG_TYPE);
    if (!raw || !row.dropTarget) return;
    ev.preventDefault();
    ev.stopPropagation();
    const ids: string[] = JSON.parse(raw);
    if (ids.includes(row.dropTarget)) return;
    onDrop(row.dropTarget, ids);
  };

  // Dropping on the pane's empty space (or a row that takes no drops) goes to paneDropTarget.
  const paneDragOver = (ev: DragEvent) => {
    if (ev.defaultPrevented || !paneDropTarget || !ev.dataTransfer.types.includes(DRAG_TYPE)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "move";
    if (dropKey !== "__pane__") setDropKey("__pane__");
  };
  const paneDrop = (ev: DragEvent) => {
    setDropKey(null);
    const raw = ev.dataTransfer.getData(DRAG_TYPE);
    if (!raw || !paneDropTarget) return;
    ev.preventDefault();
    onDrop(paneDropTarget, JSON.parse(raw));
  };

  return (
    <section
      className={`pane${focused ? " focused" : ""}${dropKey === "__pane__" ? " pane-drop" : ""}`}
      onDragOver={paneDragOver}
      onDrop={paneDrop}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropKey(null)}
      aria-label={label}
      onMouseDown={onFocus}
      style={{ "--tree-cols": template } as CSSProperties}
    >
      <div className="tree-head" role="row" onContextMenu={headerMenu}>
        <span className="sortable" onClick={() => sortOn("title")} title="Sort by title (right-click to choose columns)">
          <button
            className="cols-btn"
            aria-label="Choose columns"
            title="Choose columns"
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              onColumnsMenu(r.left, r.bottom + 2);
            }}
          >
            <Icon name="options" size={12} />
          </button>
          Title{arrow("title")}
          <ColumnHandle label="Title" width={view.title} min={120} max={2000} onWidth={(w) => onView({ ...view, title: w })} onReset={() => onView({ ...view, title: defaultTitleWidth })} />
        </span>
        {cols.map((c) => {
          const info = columnInfo[c.key];
          return (
            <span key={c.key} className={`sortable${info?.align === "right" ? " num" : ""}`} onClick={() => sortOn(c.key)} title={`Sort by ${info?.title ?? c.key}`}>
              {info?.title ?? c.key}
              {arrow(c.key)}
              <ColumnHandle label={info?.title ?? c.key} width={c.width} min={36} max={2000} onWidth={(w) => setWidth(c.key, w)} onReset={() => setWidth(c.key, 120)} />
            </span>
          );
        })}
      </div>
      <div className="tree-body" role="tree" aria-multiselectable="true" onDragLeave={(e) => e.currentTarget === e.target && setDropKey(null)}>
        {rows.map((row, index) => {
          const isSel = row.id !== null && selected.has(row.id);
          const cls = [
            "row",
            `k-${row.kind}`,
            isSel ? "selected" : "",
            dropKey === row.key ? "drop" : "",
            row.muted ? "muted" : "",
            row.errors?.length ? "has-error" : "",
          ].join(" ");
          return (
            <div
              key={row.key}
              className={cls}
              role="treeitem"
              aria-selected={isSel}
              aria-expanded={row.expandable ? row.expanded : undefined}
              aria-level={row.depth + 1}
              title={row.errors?.length ? row.errors.join("\n") : row.file?.path}
              style={tint(row) ? ({ "--tint": tint(row).toFixed(2) } as CSSProperties) : undefined}
              draggable={row.id !== null && row.kind !== "unclustered"}
              onDragStart={(e) => dragStart(row, e)}
              onDragOver={(e) => dragOver(row, e)}
              onDrop={(e) => drop(row, e)}
              onClick={(e) => onRowClick(row, index, e)}
              onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu(row, index, e.clientX, e.clientY);
              }}
              onDoubleClick={() => row.expandable && onToggle(row)}
            >
              <span className="cell title" style={{ paddingLeft: 6 + row.depth * 18 }}>
                <button
                  className={`twisty${row.expandable ? "" : " hidden"}${row.expanded ? " open" : ""}`}
                  tabIndex={-1}
                  aria-label={row.expanded ? "Collapse" : "Expand"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(row);
                  }}
                >
                  <Icon name="chevron" size={12} />
                </button>
                <StatusIcon row={row} />
                <span className="text">{row.title}</span>
                {row.extra && <span className="extra">{row.extra}</span>}
                {row.kind === "file" && row.file?.state === "changed" && <span className="star" title="Unsaved changes">*</span>}
              </span>
              {cols.map((c) => {
                if (c.key === "~match") {
                  return (
                    <span key={c.key} className="cell">
                      <MatchCell row={row} />
                    </span>
                  );
                }
                const text = cellText(row, c.key);
                return (
                  <span key={c.key} className={`cell${columnInfo[c.key]?.align === "right" ? " num" : ""}`} title={text.length > 30 ? text : undefined}>
                    {text}
                  </span>
                );
              })}
            </div>
          );
        })}
        {rows.length === 0 && <div className="empty">{emptyHint}</div>}
      </div>
    </section>
  );
}
