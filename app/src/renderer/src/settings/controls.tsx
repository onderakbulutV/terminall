// The pieces every Settings page is made of, on Apple's layout: grouped boxes of rows, each "name and help |
// controls", with controls of one height and the type of the sidebar (15px names, 14px everything else).
import type { ReactNode } from "react";

/** A titled box of rows; `about` is a line under the title. */
export function Group({ title, about, children }: { title?: string; about?: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      {title && <h3 className="px-1 text-title font-semibold text-bright">{title}</h3>}
      {about && <p className="px-1 text-body text-muted">{about}</p>}
      {(title || about) && <div className="h-2" />}
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-panel">{children}</div>
    </section>
  );
}

/** A settings row: the name (and a line of help) on the left, the controls on the right, centred on each other. */
export function Field({ name, help, disabled = false, children }: { name: ReactNode; help?: string; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className={`flex min-h-12 items-center gap-6 px-4 py-3 ${disabled ? "opacity-55" : ""}`}>
      <div className="min-w-0 flex-1">
        <div className="text-title text-bright">{name}</div>
        {help && <div className="mt-0.5 text-body text-muted">{help}</div>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}

/** A full-width part of a group (lists, text areas). */
export function Wide({ children }: { children: ReactNode }) {
  return <div className="px-4 py-3.5">{children}</div>;
}

type Tone = "plain" | "primary" | "danger";
const TONES: Record<Tone, string> = {
  plain: "border-border bg-bar text-text hover:border-border-focus hover:text-bright",
  primary: "border-transparent bg-accent text-bg hover:brightness-110",
  danger: "border-err/50 bg-err/10 text-err hover:border-err",
};

/** The height every control on a row has, so they line up. */
const CONTROL = "h-8 rounded-lg text-body";

export function Button({ tone = "plain", className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button type="button" {...rest}
      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 border px-3.5 font-medium disabled:cursor-default disabled:opacity-50 ${CONTROL} ${TONES[tone]} ${className}`} />
  );
}

/** An on/off switch at macOS's size (a checkbox underneath, so it works with the keyboard and screen readers). */
export function Toggle({ on, onChange, disabled = false, label }: { on: boolean; onChange(on: boolean): void; disabled?: boolean; label: string }) {
  return (
    <input type="checkbox" role="switch" aria-label={label} checked={on} disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-[22px] w-[38px] shrink-0 cursor-pointer appearance-none rounded-full bg-border transition-colors before:block before:size-[18px] before:translate-x-[2px] before:translate-y-[2px] before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-[18px] disabled:cursor-default disabled:opacity-50" />
  );
}

/** A choice of a few, as segments side by side. */
export function Segmented<T extends string>({ items, value, onChange, label }:
  { items: [T, string][]; value: T; onChange(value: T): void; label: string }) {
  return (
    <span role="group" aria-label={label} className={`inline-flex gap-0.5 bg-bar p-0.5 ${CONTROL} border border-border`}>
      {items.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`cursor-pointer rounded-md px-3 ${value === id ? "bg-panel text-bright shadow-sm" : "text-muted hover:text-bright"}`}>
          {text}
        </button>
      ))}
    </span>
  );
}

export function Select({ className = "", ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`cursor-pointer border border-border bg-bar px-2.5 text-bright outline-none focus:border-accent disabled:cursor-default ${CONTROL} ${className}`} />;
}

export const inputClass = `border border-border bg-bar px-2.5 text-bright outline-none placeholder:text-faint focus:border-accent disabled:opacity-50 ${CONTROL}`;

/** A quiet line under a page. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="-mt-4 mb-7 px-1 text-body text-muted">{children}</p>;
}

/** The buttons under a group. */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="-mt-4 mb-7 flex flex-wrap items-center gap-2 empty:hidden">{children}</div>;
}
