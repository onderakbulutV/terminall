// The window's one drop-down menu of actions (components/Select is the one drop-down for a choice): a menu under the
// button that opened it (or above it, or at the pointer for a right click), its items, and MenuButton, which puts a
// button and its menu together. An item closes its menu when chosen, so callers only say what it does.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Closes the menu an item is in (a no-op outside one). */
const CloseMenu = createContext<() => void>(() => undefined);

/** A small menu under the button that opened it (above it with `up`, for a field at the bottom), or at the pointer
 *  (`at`, for a right click, drawn over the whole page so nothing it was opened in, such as the title bar that moves
 *  the window, takes its clicks); a click elsewhere or Esc closes it. `align` puts it under the button's left or right
 *  edge (inside a MenuButton); without it, it sits at the top right of the row that holds it. */
export function Menu({ onClose, at, up = false, align, children }:
  { onClose(): void; at?: { x: number; y: number }; up?: boolean; align?: "left" | "right"; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const inside = at ? box.current?.contains(e.target as Node) : box.current?.parentElement?.contains(e.target as Node);
      if (box.current && !inside) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose, at]);
  const place = at ? { position: "fixed" as const, left: Math.min(at.x, window.innerWidth - 270), top: Math.min(at.y, window.innerHeight - 120) } : undefined;
  const side = align === "right" ? "right-0" : "left-0";
  const where = at ? "" : up ? `absolute bottom-full mb-2 ${side}` : align ? `absolute top-full mt-1 ${side}` : "absolute top-8 right-1";
  const menu = (
    <CloseMenu.Provider value={onClose}>
      <div ref={box} role="menu" style={place}
        className={`no-drag z-30 min-w-56 max-w-96 rounded-lg border border-border-focus bg-panel py-1 text-body shadow-2xl ${where}`}>
        {children}
      </div>
    </CloseMenu.Provider>
  );
  return at ? createPortal(menu, document.body) : menu;
}

/** One action in a menu; choosing it closes the menu, unless `keepOpen` (an item that opens more inside the menu). */
export function MenuItem({ icon, danger, disabled, keepOpen = false, onClick, children }:
  { icon?: ReactNode; danger?: boolean; disabled?: boolean; keepOpen?: boolean; onClick(): void; children: ReactNode }) {
  const close = useContext(CloseMenu);
  return (
    <button type="button" role="menuitem" disabled={disabled}
      onClick={() => { if (!keepOpen) close(); onClick(); }}
      className={`flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap hover:bg-row-hover disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent ${danger ? "text-err" : "text-text"}`}>
      {icon && <span className="grid size-4 shrink-0 place-items-center text-muted">{icon}</span>}
      {children}
    </button>
  );
}

/** A line between groups of items. */
export function MenuSeparator() {
  return <div role="separator" className="my-1 border-t border-border" />;
}

/** A button and the menu it opens. `button` draws the button, given whether the menu is open, how to open or close
 *  it, and the attributes that say it opens a menu; the items go in `children`. */
export function MenuButton({ button, up, align = "right", onClose, className = "", children }: {
  button(menu: { open: boolean; toggle(): void; props: { "aria-haspopup": "menu"; "aria-expanded": boolean } }): ReactNode;
  up?: boolean;
  align?: "left" | "right";
  /** Called whenever the menu closes (to reset what it showed inside). */
  onClose?(): void;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => { setOpen(false); onClose?.(); };
  return (
    <span className={`relative inline-flex ${className}`}>
      {button({ open, toggle: () => (open ? close() : setOpen(true)), props: { "aria-haspopup": "menu", "aria-expanded": open } })}
      {open && <Menu up={up} align={align} onClose={close}>{children}</Menu>}
    </span>
  );
}
