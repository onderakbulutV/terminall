// Small pieces the Library and preset views share: buttons, labelled fields and section labels.
import type { ReactNode } from "react";

const BUTTON = "cursor-pointer rounded-md border px-3 py-1 text-body disabled:cursor-default disabled:opacity-50";

export function Button({ children, onClick, primary = false, disabled = false }: {
  children: ReactNode; onClick(): void; primary?: boolean; disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`${BUTTON} ${primary ? "border-accent/50 bg-accent/15 text-bright hover:border-accent"
        : "border-border text-muted hover:border-border-focus hover:text-bright"}`}>
      {children}
    </button>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[8rem_1fr] items-center gap-2 text-body">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

export const Label = ({ children }: { children: ReactNode }) =>
  <p className="mt-4 mb-1 text-body font-medium text-faint">{children}</p>;

export const INPUT = "min-w-0 rounded-md border border-border bg-bar px-2 py-1 text-body text-bright outline-none placeholder:text-faint focus:border-accent";

export const Actions = ({ children }: { children: ReactNode }) => <div className="mt-4 flex flex-wrap gap-2">{children}</div>;
