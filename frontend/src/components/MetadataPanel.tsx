import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { MetadataView, TagRow } from "../types";
import type { CSSProperties } from "react";
import { ColumnHandle } from "./ColumnHandle";
import { Icon } from "./Icons";

// Picard joins multiple values with "; " for display and editing.
const JOINER = "; ";

interface Props {
  view: MetadataView | null;
  hasSelection: boolean;
  onEdit: (tag: string, values: string[] | null, revert?: boolean) => Promise<void>;
  /** Tag and Original Value column widths in pixels; New Value takes the rest. */
  cols: [number, number];
  defaultCols: [number, number];
  onCols: (cols: [number, number]) => void;
}

function EditInput({ initial, onDone }: { initial: string; onDone: (value: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") onDone(e.currentTarget.value);
    if (e.key === "Escape") onDone(null);
  };
  return <input ref={ref} className="cell-edit" defaultValue={initial} onKeyDown={key} onBlur={(e) => onDone(e.currentTarget.value)} />;
}

export function MetadataPanel({ view, hasSelection, onEdit, cols, defaultCols, onCols }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState("");

  useEffect(() => {
    setEditing(null);
    setAdding(false);
  }, [view]);

  const commit = async (row: TagRow, text: string | null) => {
    setEditing(null);
    if (text === null) return;
    const current = row.values ? row.values.join(JOINER) : null;
    if (current !== null && text === current) return;
    if (current === null && text === "") return;
    await onEdit(row.tag, text.split(JOINER).map((v) => v.trim()).filter(Boolean));
  };

  const addTag = async (value: string | null) => {
    const tag = newTag.trim();
    setAdding(false);
    setNewTag("");
    if (value === null || !tag) return;
    await onEdit(tag, value.split(JOINER).map((v) => v.trim()).filter(Boolean));
  };

  const rows = view?.rows ?? [];
  const covers = view?.images ?? [];
  const newCover = covers.find((c) => c.which === "new");
  const origCover = covers.find((c) => c.which === "orig");

  return (
    <section className="metadata" aria-label="Metadata" style={{ "--meta-cols": `${cols[0]}px ${cols[1]}px minmax(120px, 1fr) 52px` } as CSSProperties}>
      <div className="meta-table">
        <div className="meta-head" role="row">
          <span>
            Tag
            <ColumnHandle label="Tag" width={cols[0]} min={80} max={600} onWidth={(w) => onCols([w, cols[1]])} onReset={() => onCols([defaultCols[0], cols[1]])} />
          </span>
          <span>
            Original Value
            <ColumnHandle label="Original Value" width={cols[1]} min={100} max={1600} onWidth={(w) => onCols([cols[0], w])} onReset={() => onCols([cols[0], defaultCols[1]])} />
          </span>
          <span>New Value</span>
          <span />
        </div>
        <div className="meta-body">
          {!hasSelection && <div className="empty">Select a file, track, cluster or album to see its tags.</div>}
          {hasSelection && view && rows.length === 0 && <div className="empty">No tags to show for this selection.</div>}
          {rows.map((row) => (
            <div key={row.tag} className={`meta-row k-${row.kind}`} role="row">
              <span className="tag" title={row.tag}>
                {row.name}
              </span>
              <span className={`val old${row.grouped ? " grouped" : ""}`} title={row.old}>
                {row.old}
              </span>
              {editing === row.tag ? (
                <span className="val">
                  <EditInput initial={row.values ? row.values.join(JOINER) : ""} onDone={(v) => commit(row, v)} />
                </span>
              ) : (
                <span
                  className={`val new${row.grouped ? " grouped" : ""}${row.readonly ? " readonly" : " editable"}`}
                  title={row.readonly ? `${row.new} (read-only)` : `${row.new}\nDouble-click to edit`}
                  onDoubleClick={() => !row.readonly && setEditing(row.tag)}
                >
                  {row.kind === "removed" ? <s>{row.old}</s> : row.new}
                </span>
              )}
              <span className="row-actions">
                {row.kind !== "unchanged" && !row.readonly && (
                  <button className="icon-btn" title="Use original value" aria-label={`Use original value of ${row.name}`} onClick={() => onEdit(row.tag, null, true)}>
                    <Icon name="undo" size={13} />
                  </button>
                )}
                {row.removable && !row.readonly && row.kind !== "removed" && (
                  <button className="icon-btn" title="Remove tag" aria-label={`Remove ${row.name}`} onClick={() => onEdit(row.tag, [])}>
                    <Icon name="remove" size={12} />
                  </button>
                )}
              </span>
            </div>
          ))}
          {hasSelection && view && view.objects > 0 && (
            <div className="meta-row add-row">
              {adding ? (
                <>
                  <span className="tag">
                    <input className="cell-edit" placeholder="tag name" value={newTag} autoFocus onChange={(e) => setNewTag(e.target.value)} />
                  </span>
                  <span />
                  <span className="val">
                    <input
                      className="cell-edit"
                      placeholder="value (separate several with ; )"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") addTag(e.currentTarget.value);
                        if (e.key === "Escape") addTag(null);
                      }}
                    />
                  </span>
                  <span />
                </>
              ) : (
                <button className="link-btn" onClick={() => setAdding(true)}>
                  <Icon name="add" size={12} /> Add tag
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <aside className="cover-box" aria-label="Cover art">
        <figure>
          {newCover ? <img src={newCover.url} alt={`New cover art: ${newCover.types}`} /> : <div className="no-cover">No cover</div>}
          <figcaption>{newCover ? `New · ${newCover.width}×${newCover.height}` : "New"}</figcaption>
        </figure>
        <figure className="small">
          {origCover ? <img src={origCover.url} alt={`Original cover art: ${origCover.types}`} /> : <div className="no-cover">None</div>}
          <figcaption>Original</figcaption>
        </figure>
      </aside>
    </section>
  );
}
