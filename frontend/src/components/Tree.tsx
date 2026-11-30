import { useState, type CSSProperties, type DragEvent, type MouseEvent } from "react";
import type { FileInfo } from "../types";
import { formatLength, type Row } from "../tree";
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

function matchClass(sim: number): string {
  if (sim >= 0.9) return "m-good";
  if (sim >= 0.7) return "m-ok";
  if (sim >= 0.5) return "m-weak";
  return "m-bad";
}

function FileBadge({ f }: { f: FileInfo }) {
  if (f.state === "error") return <Icon name="warn" size={13} className="badge err" />;
  if (f.state === "pending") return <span className="badge pending" title="Working…" />;
  return null;
}

function MatchDot({ files }: { files: FileInfo[] }) {
  if (!files.length) return <span className="dot none" title="No file matched" />;
  const best = Math.max(...files.map((f) => f.similarity));
  const changed = files.some((f) => f.state === "changed");
  return (
    <span
      className={`dot ${matchClass(best)}${changed ? " changed" : ""}`}
      title={`Match ${Math.round(best * 100)}%${changed ? ", unsaved changes" : ""}${files.length > 1 ? `, ${files.length} files` : ""}`}
    />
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
  /** Title and Length column widths in pixels; Artist takes the rest. */
  cols: [number, number];
  defaultCols: [number, number];
  onCols: (cols: [number, number]) => void;
}

export function Tree({ label, rows, selected, focused, emptyHint, onRowClick, onToggle, onDragIds, onDrop, onFocus, onContextMenu, cols, defaultCols, onCols }: Props) {
  const [titleW, lengthW] = cols;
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
    const ids: string[] = JSON.parse(raw);
    if (ids.includes(row.dropTarget)) return;
    onDrop(row.dropTarget, ids);
  };

  return (
    <section
      className={`pane${focused ? " focused" : ""}`}
      aria-label={label}
      onMouseDown={onFocus}
      style={{ "--tree-cols": `${titleW}px ${lengthW}px minmax(80px, 1fr)` } as CSSProperties}
    >
      <div className="tree-head" role="row">
        <span>
          Title
          <ColumnHandle label="Title" width={titleW} min={120} max={1600} onWidth={(w) => onCols([w, lengthW])} onReset={() => onCols([defaultCols[0], lengthW])} />
        </span>
        <span className="num">
          Length
          <ColumnHandle label="Length" width={lengthW} min={44} max={200} onWidth={(w) => onCols([titleW, w])} onReset={() => onCols([titleW, defaultCols[1]])} />
        </span>
        <span>Artist</span>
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
                {row.kind === "track" ? <MatchDot files={row.matched ?? []} /> : <Icon name={ICONS[row.kind]} size={14} className="kind-icon" />}
                {row.file && <FileBadge f={row.file} />}
                <span className="text">{row.title}</span>
                {row.extra && <span className="extra">{row.extra}</span>}
                {row.kind === "file" && row.file?.state === "changed" && <span className="star" title="Unsaved changes">*</span>}
              </span>
              <span className="cell num">{formatLength(row.length)}</span>
              <span className="cell">{row.artist}</span>
            </div>
          );
        })}
        {rows.length === 0 && <div className="empty">{emptyHint}</div>}
      </div>
    </section>
  );
}
