import { useCallback, useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";

/** Pane and column sizes the user can drag, remembered in this browser. */
export interface Layout {
  /** Width of the left pane, as a fraction of the window. */
  leftFrac: number;
  /** Height of the tag panel, in pixels. */
  metaHeight: number;
  /** Title and Length column widths of each tree, in pixels; Artist takes the rest. */
  leftCols: [number, number];
  rightCols: [number, number];
  /** Tag and Original Value column widths of the tag table; New Value takes the rest. */
  metaCols: [number, number];
}

export const DEFAULT_LAYOUT: Layout = {
  leftFrac: 0.5,
  metaHeight: 300,
  leftCols: [340, 64],
  rightCols: [380, 64],
  metaCols: [190, 420],
};

const KEY = "discern.layout";

function load(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved ? { ...DEFAULT_LAYOUT, ...saved } : DEFAULT_LAYOUT;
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
