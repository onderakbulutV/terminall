// The pieces every Settings page is made of: groups of rows, each "name and help | controls".
import type { ReactNode } from "react";

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      {title && <h3 className="mb-1.5 text-xs font-semibold text-bright">{title}</h3>}
      <div className="divide-y divide-border rounded-lg border border-border bg-panel">{children}</div>
    </section>
  );
}

/** A settings row: the name (and a line of help) on the left, the controls on the right. */
export function Field({ name, help, disabled = false, children }: { name: ReactNode; help?: string; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className={`flex items-center gap-4 px-4 py-2.5 ${disabled ? "opacity-55" : ""}`}>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-bright">{name}</div>
        {help && <div className="mt-0.5 text-[11px] leading-snug text-muted">{help}</div>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}

/** A full-width part of a group (lists, text areas). */
export function Wide({ children }: { children: ReactNode }) {
  return <div className="px-4 py-3">{children}</div>;
}

type Tone = "plain" | "primary" | "danger";
const TONES: Record<Tone, string> = {
  plain: "border-border bg-bar text-text hover:border-border-focus hover:text-bright",
  primary: "border-accent/50 bg-accent/15 text-bright hover:border-accent",
  danger: "border-err/50 bg-err/10 text-err hover:border-err",
};

export function Button({ tone = "plain", className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button type="button" {...rest}
      className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs disabled:cursor-default disabled:opacity-50 ${TONES[tone]} ${className}`} />
  );
}

/** An on/off switch (a checkbox underneath, so it works with the keyboard and screen readers). */
export function Toggle({ on, onChange, disabled = false, label }: { on: boolean; onChange(on: boolean): void; disabled?: boolean; label: string }) {
  return (
    <input type="checkbox" role="switch" aria-label={label} checked={on} disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-7 cursor-pointer appearance-none rounded-full bg-border transition-colors before:block before:h-3 before:w-3 before:translate-x-0.5 before:rounded-full before:bg-white before:transition-transform checked:bg-accent checked:before:translate-x-3.5 disabled:cursor-default disabled:opacity-50" />
  );
}

/** A choice of a few, as buttons side by side. */
export function Segmented<T extends string>({ items, value, onChange, label }:
  { items: [T, string][]; value: T; onChange(value: T): void; label: string }) {
  return (
    <span role="group" aria-label={label} className="inline-flex overflow-hidden rounded-md border border-border">
      {items.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`cursor-pointer border-l border-border px-2.5 py-1 text-xs first:border-l-0 ${
            value === id ? "bg-accent/20 text-bright" : "bg-bar text-muted hover:text-bright"}`}>
          {text}
        </button>
      ))}
    </span>
  );
}

export function Select({ className = "", ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`cursor-pointer rounded-md border border-border bg-bar px-2 py-1 text-xs text-bright outline-none focus:border-accent disabled:cursor-default ${className}`} />;
}

export const inputClass = "rounded-md border border-border bg-bar px-2 py-1 text-xs text-bright outline-none placeholder:text-faint focus:border-accent disabled:opacity-50";

/** A quiet line under a page. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[11px] leading-relaxed text-muted">{children}</p>;
}

/** The buttons under a group. */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center gap-2">{children}</div>;
}
