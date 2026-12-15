import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { nextFocus } from "./modalFocus";

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";
const open: number[] = [];
let made = 0;

// The window's one dialog: a dimmed backdrop, Esc and a click outside close it, and Tab stays inside it.
export function Modal({ onClose, role = "dialog", label, labelledBy, describedBy, initialFocus, className, children }: {
  onClose(): void; role?: "dialog" | "alertdialog"; label?: string; labelledBy?: string; describedBy?: string;
  initialFocus?: RefObject<HTMLElement | null>; className: string; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const id = ++made;
    open.push(id);
    const before = document.activeElement as HTMLElement | null;
    (initialFocus?.current ?? box.current?.querySelector<HTMLElement>(FOCUSABLE) ?? box.current)?.focus();
    const keys = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== id || !box.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      } else if (e.key === "Tab") {
        const all = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const to = nextFocus(all.indexOf(document.activeElement as HTMLElement), all.length, e.shiftKey);
        if (to >= 0) {
          e.preventDefault();
          all[to].focus();
        }
      }
    };
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("keydown", keys, true);
      open.splice(open.indexOf(id), 1);
      before?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={box} role={role} aria-modal="true" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy} tabIndex={-1}
        className={`modal-in rounded-xl border border-border-focus bg-panel shadow-2xl shadow-black/40 outline-none ${className}`}>
        {children}
      </div>
    </div>
  );
}
