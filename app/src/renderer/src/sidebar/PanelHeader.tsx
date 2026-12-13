import type { ReactNode } from "react";

/** A sidebar panel's title line, with its actions on the right. */
export function PanelHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between pr-2 pl-3">
      <span className="text-body font-semibold text-muted">{title}</span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

/** An icon button in a panel's title line. */
export function PanelAction({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid size-7 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright">
      {children}
    </button>
  );
}
