import type { ReactNode } from "react";

/** A sidebar panel's title line, with its actions on the right. */
export function PanelHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between px-3">
      <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

/** An icon button in a panel's title line. */
export function PanelAction({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid size-6 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright">
      {children}
    </button>
  );
}
