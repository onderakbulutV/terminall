import { useEffect, useRef, type ReactNode } from "react";

/** A small menu under the button that opened it; a click elsewhere or Esc closes it. */
export function Menu({ onClose, children }: { onClose(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.parentElement?.contains(e.target as Node)) onClose();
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
  }, [onClose]);
  return (
    <div ref={box} role="menu"
      className="absolute top-7 right-1 z-30 w-56 rounded-lg border border-border-focus bg-panel py-1 text-[12px] shadow-2xl">
      {children}
    </div>
  );
}

export function MenuItem({ icon, danger, onClick, children }: { icon?: ReactNode; danger?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left hover:bg-row-hover ${danger ? "text-err" : "text-text"}`}>
      {icon && <span className="grid size-4 shrink-0 place-items-center text-muted">{icon}</span>}
      {children}
    </button>
  );
}
