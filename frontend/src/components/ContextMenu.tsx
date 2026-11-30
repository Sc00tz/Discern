import { useEffect, useRef } from "react";

export interface MenuItem {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  /** Shows a check mark; such items leave the menu open, to tick several. */
  checked?: boolean;
  onSelect: () => void;
}

export interface MenuHeading {
  heading: string;
}

export type MenuEntry = MenuItem | MenuHeading | "separator";

interface Props {
  x: number;
  y: number;
  items: MenuEntry[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  // Keep the menu on screen.
  const style = { left: Math.max(8, Math.min(x, window.innerWidth - 250)), top: Math.max(8, Math.min(y, window.innerHeight - items.length * 30 - 16)) };

  return (
    <div ref={ref} className="context-menu" role="menu" style={style}>
      {items.map((item, i) =>
        item === "separator" ? (
          <div key={i} className="sep" role="separator" />
        ) : "heading" in item ? (
          <div key={i} className="menu-heading">
            {item.heading}
          </div>
        ) : (
          <button
            key={i}
            role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.checked}
            disabled={item.disabled}
            onClick={() => {
              if (item.checked === undefined) onClose();
              item.onSelect();
            }}
          >
            <span>
              {item.checked !== undefined && <span className="check">{item.checked ? "✓" : ""}</span>}
              {item.label}
            </span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
