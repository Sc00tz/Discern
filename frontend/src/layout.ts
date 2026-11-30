import { useCallback, useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";

/** Pane and column sizes the user can drag, remembered in this browser. */
export interface ColumnSpec {
  key: string;
  width: number;
}

export interface PaneView {
  /** Width of the Title column, which is always shown first. */
  title: number;
  /** The other columns, in order. */
  cols: ColumnSpec[];
  /** Sorted by this column (``title`` included), or not sorted. */
  sort: { key: string; desc: boolean } | null;
}

export interface Layout {
  /** Width of the left pane, as a fraction of the window. */
  leftFrac: number;
  /** Height of the tag panel, in pixels. */
  metaHeight: number;
  /** The columns of each tree. */
  leftView: PaneView;
  rightView: PaneView;
  /** Tag and Original Value column widths of the tag table; New Value takes the rest. */
  metaCols: [number, number];
}

export const DEFAULT_LAYOUT: Layout = {
  leftFrac: 0.5,
  metaHeight: 300,
  leftView: { title: 340, cols: [{ key: "~length", width: 76 }, { key: "artist", width: 200 }], sort: null },
  rightView: { title: 380, cols: [{ key: "~length", width: 76 }, { key: "artist", width: 200 }, { key: "~match", width: 80 }], sort: null },
  metaCols: [190, 420],
};

const KEY = "discern.layout";

function load(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!saved) return DEFAULT_LAYOUT;
    const valid = (v: unknown) => !!v && typeof v === "object" && Array.isArray((v as PaneView).cols) && typeof (v as PaneView).title === "number";
    return {
      ...DEFAULT_LAYOUT,
      ...saved,
      leftView: valid(saved.leftView) ? saved.leftView : DEFAULT_LAYOUT.leftView,
      rightView: valid(saved.rightView) ? saved.rightView : DEFAULT_LAYOUT.rightView,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function useLayout(): [Layout, (patch: Partial<Layout>) => void] {
  const [layout, setLayout] = useState<Layout>(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(layout));
    } catch {
      /* private window or storage blocked: sizes just aren't remembered */
    }
  }, [layout]);
  const update = useCallback((patch: Partial<Layout>) => setLayout((l) => ({ ...l, ...patch })), []);
  return [layout, update];
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Start dragging from a pointer-down: ``onMove`` gets the distance moved since the start.
 * The pointer is captured, so the drag keeps going outside the handle.
 */
export function startDrag(ev: ReactPointerEvent, onMove: (dx: number, dy: number) => void) {
  ev.preventDefault();
  ev.stopPropagation();
  const target = ev.currentTarget as HTMLElement;
  const { clientX: x0, clientY: y0, pointerId } = ev;
  target.setPointerCapture(pointerId);
  document.body.classList.add("dragging");
  const move = (e: PointerEvent) => onMove(e.clientX - x0, e.clientY - y0);
  const up = () => {
    target.releasePointerCapture(pointerId);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", up);
    document.body.classList.remove("dragging");
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", up);
}
