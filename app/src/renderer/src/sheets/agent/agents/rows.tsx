// Rows of a grouped list, as in the window's settings: a label with its help on the left and the control on the
// right, or (Wide) the control under the label across the whole width.
import type { ReactNode } from "react";

export const Group = ({ children }: { children: ReactNode }) =>
  <div className="divide-y divide-border rounded-lg border border-border bg-panel">{children}</div>;

export function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2 text-xs">
      <div className="min-w-0">
        <p className="text-bright">{label}</p>
        {help && <p className="mt-0.5 text-[11px] text-muted">{help}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Wide({ label, help, extra, children }: { label: string; help?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-bright">{label}</p>
          {help && <p className="mt-0.5 text-[11px] text-muted">{help}</p>}
        </div>
        {extra}
      </div>
      {children}
    </div>
  );
}
