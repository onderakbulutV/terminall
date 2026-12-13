// Rows of a grouped list, as in Settings (the same sizes and spacing): a label with its help on the left and the control on the
// right, or (Wide) the control under the label across the whole width.
import type { ReactNode } from "react";

export const Group = ({ children }: { children: ReactNode }) =>
  <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-panel">{children}</div>;

export function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 px-4 py-3 text-body">
      <div className="min-w-0">
        <p className="text-title text-bright">{label}</p>
        {help && <p className="mt-0.5 text-body text-muted">{help}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Wide({ label, help, extra, children }: { label: string; help?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3 text-body">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-title text-bright">{label}</p>
          {help && <p className="mt-0.5 text-body text-muted">{help}</p>}
        </div>
        {extra}
      </div>
      {children}
    </div>
  );
}
