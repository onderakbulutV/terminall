import { useEffect, useRef, type ReactNode } from "react";

/** A small menu under the button that opened it (above it with `up`, for a field at the bottom), or at the pointer
 *  (`at`, for a right click); a click elsewhere or Esc closes it. */
export function Menu({ onClose, at, up = false, align = "left", children }:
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
  return (
    <div ref={box} role="menu" style={place}
      className={`z-30 min-w-64 max-w-96 rounded-lg border border-border-focus bg-panel py-1 text-body shadow-2xl ${at ? "" : up ? `absolute bottom-full mb-2 ${align === "right" ? "right-0" : "left-0"}` : "absolute top-8 right-1"}`}>
      {children}
    </div>
  );
}

export function MenuItem({ icon, danger, disabled, onClick, children }: { icon?: ReactNode; danger?: boolean; disabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled}
      className={`flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap hover:bg-row-hover disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent ${danger ? "text-err" : "text-text"}`}>
      {icon && <span className="grid size-4 shrink-0 place-items-center text-muted">{icon}</span>}
      {children}
    </button>
  );
}
