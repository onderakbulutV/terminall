// The window's one drop-down menu of actions (components/Select is the one drop-down for a choice): a menu under the
// button that opened it (or above it, or at the pointer for a right click), its items, and MenuButton, which puts a
// button and its menu together. An item closes its menu when chosen, so callers only say what it does.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronIcon } from "./icons";
import { menuPlace, submenuPlace } from "./menuPlace";

/** Closes the menu an item is in (a no-op outside one). */
const CloseMenu = createContext<() => void>(() => undefined);

/** Which of a menu's submenus is open: one at a time, so opening one closes the other in the same moment. */
const OpenSubMenu = createContext<[string | null, Dispatch<SetStateAction<string | null>>]>([null, () => undefined]);

/** A small menu under the button that opened it (above it with `up`, for a field at the bottom), or at the pointer
 *  (`at`, for a right click). It is drawn over the whole page, so a list that scrolls or a title bar that moves the
 *  window can't cut it off or take its clicks, and it opens where there is room (menuPlace.ts). A click elsewhere,
 *  Esc, or a scroll closes it. `align` puts it under the button's left or right edge (inside a MenuButton); without
 *  it, it sits at the top right of the row that holds it. */
export function Menu({ onClose, at, up = false, align, children }:
  { onClose(): void; at?: { x: number; y: number }; up?: boolean; align?: "left" | "right"; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);          // where the menu was opened: its parent is the anchor
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const sub = useState<string | null>(null);
  useLayoutEffect(() => {
    const menu = box.current;
    if (!menu) return;
    const r = mark.current?.parentElement?.getBoundingClientRect();
    setPlace(menuPlace({ at, up, align, anchor: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : undefined },
      menu.offsetWidth, menu.offsetHeight, { width: window.innerWidth, height: window.innerHeight }));
  }, [at, up, align]);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const target = e.target as Node;
      const inside = box.current?.contains(target) || (!at && mark.current?.parentElement?.contains(target));
      if (box.current && !inside) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // the menu stays where it opened: scrolling what holds its button closes it (not a terminal printing elsewhere)
    const scrolled = (e: Event) => {
      const anchor = mark.current?.parentElement;
      const where = e.target instanceof Node ? e.target : document;
      if (!at && anchor && where.contains(anchor)) onClose();
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose, at]);
  const menu = (
    <CloseMenu.Provider value={onClose}>
      <div ref={box} role="menu" style={{ position: "fixed", left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
        className="no-drag z-50 max-h-[calc(100vh-1rem)] min-w-56 max-w-96 overflow-y-auto rounded-lg border border-border-focus bg-panel py-1 text-body shadow-2xl">
        <OpenSubMenu.Provider value={sub}>{children}</OpenSubMenu.Provider>
      </div>
    </CloseMenu.Provider>
  );
  return <><span ref={mark} hidden />{createPortal(menu, document.body)}</>;
}

/** One action in a menu (`checked`: with a tick, as the current one); choosing it closes the menu, unless `keepOpen` (an item that opens more inside the menu). */
export function MenuItem({ icon, danger, disabled, checked, keepOpen = false, onClick, children }:
  { icon?: ReactNode; danger?: boolean; disabled?: boolean; checked?: boolean; keepOpen?: boolean; onClick(): void; children: ReactNode }) {
  const close = useContext(CloseMenu);
  return (
    <button type="button" role="menuitem" disabled={disabled}
      onClick={() => { if (!keepOpen) close(); onClick(); }}
      className={`flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap hover:bg-row-hover disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent ${danger ? "text-err" : "text-text"}`}>
      {icon && <span className="grid size-4 shrink-0 place-items-center text-muted">{icon}</span>}
      {children}
      {checked && <CheckIcon className="ml-auto size-4 shrink-0 text-accent" />}
    </button>
  );
}

/** A choice that is on or off; the menu stays open, so several can be changed at once. */
export function MenuCheck({ on, onChange, children }: { on: boolean; onChange(on: boolean): void; children: ReactNode }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => onChange(!on)}
      className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap text-text hover:bg-row-hover">
      <span className="grid size-4 shrink-0 place-items-center text-accent">{on && <CheckIcon className="size-4" />}</span>
      {children}
    </button>
  );
}

// the pointer may cut a corner on its way to a submenu, over the row of another
const LEAVE_MS = 300;
const SWITCH_MS = 100;

/** An item that opens more items beside it: on hover, a click, Enter or the right arrow; the left arrow or Esc goes
 *  back to it. With `onPick` the item does something itself when clicked, with its current choice (`value`), and its
 *  items change the choice. */
export function SubMenu({ icon, label, value, onPick, children }:
  { icon?: ReactNode; label: string; value?: string; onPick?(): void; children: ReactNode }) {
  const close = useContext(CloseMenu);
  const id = useId();
  const [opened, setOpened] = useContext(OpenSubMenu);
  const open = opened === id;
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const row = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const byKey = useRef(false);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useLayoutEffect(() => {
    if (!open || !row.current || !box.current) return setPlace(null);
    const r = row.current.getBoundingClientRect();
    setPlace(submenuPlace(r, box.current.offsetWidth, box.current.offsetHeight, { width: window.innerWidth, height: window.innerHeight }));
  }, [open]);
  useEffect(() => {
    // a list with a field to search it is typed in right away
    if (place) box.current?.querySelector<HTMLElement>(byKey.current ? "input, [role=menuitem]" : "input")?.focus();
    byKey.current = false;
  }, [place]);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const show = (key: boolean) => {
    clearTimeout(waiting.current);
    if (key && open) box.current?.querySelector<HTMLElement>("input, [role=menuitem]")?.focus();
    else byKey.current = key;
    setOpened(id);
  };
  const hide = () => setOpened((now) => (now === id ? null : now));
  const enter = () => {
    clearTimeout(waiting.current);
    if (opened && !open) waiting.current = setTimeout(() => show(false), SWITCH_MS);
    else show(false);
  };
  const leave = () => { clearTimeout(waiting.current); waiting.current = setTimeout(hide, LEAVE_MS); };
  const back = () => { hide(); row.current?.focus(); };
  return (
    <div onMouseEnter={enter} onMouseLeave={leave}
      onKeyDown={(e) => {
        const typed = e.target instanceof HTMLInputElement && e.target.value !== "";      // then ← moves in the text
        if (open && ((e.key === "ArrowLeft" && !typed) || e.key === "Escape")) { e.preventDefault(); e.stopPropagation(); back(); }
      }}>
      <button ref={row} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { if (onPick) { close(); onPick(); } else show(e.detail === 0); }}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); show(true); } }}
        className={`flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap text-text hover:bg-row-hover ${open ? "bg-row-hover" : ""}`}>
        {icon && <span className="grid size-4 shrink-0 place-items-center text-muted">{icon}</span>}
        <span className="flex-1">{label}</span>
        {value && <span className="pl-6 text-muted">{value}</span>}
        <ChevronIcon open={false} className="size-3.5 text-muted" />
      </button>
      {open && (
        <div ref={box} role="menu" aria-label={label}
          style={{ position: "fixed", left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
          className="max-h-[calc(100vh-1rem)] min-w-44 max-w-96 overflow-y-auto rounded-lg border border-border-focus bg-panel py-1 text-body shadow-2xl">
          {children}
        </div>
      )}
    </div>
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
