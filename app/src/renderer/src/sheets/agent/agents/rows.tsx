// Rows of a grouped list, as in Settings (the same sizes and spacing): a name, with a short explanation behind its ⓘ,
// and the control on the right, or (Wide) the control under the name across the whole width.
import type { ReactNode } from "react";
import { InfoTip } from "../../../components/InfoTip";

export const Group = ({ children }: { children: ReactNode }) =>
  <div className="divide-y divide-border rounded-xl border border-border bg-panel">{children}</div>;

function Name({ label, help }: { label: string; help?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-title text-bright">
      {label}{help && <InfoTip text={help} label={`About ${label}`} />}
    </p>
  );
}

export function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 px-4 py-2.5 text-body">
      <Name label={label} help={help} />
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Wide({ label, help, extra, children }: { label: string; help?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3 text-body">
      <div className="flex items-center justify-between gap-2">
        <Name label={label} help={help} />
        {extra}
      </div>
      {children}
    </div>
  );
}
