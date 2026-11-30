import { clamp, startDrag } from "../layout";

/** A draggable right edge for a column header. Double-click restores the default width. */
export function ColumnHandle({ width, min, max, onWidth, onReset, label }: { width: number; min: number; max: number; onWidth: (w: number) => void; onReset: () => void; label: string }) {
  return (
    <span
      className="col-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => startDrag(e, (dx) => onWidth(clamp(width + dx, min, max)))}
      onDoubleClick={onReset}
    />
  );
}
