// The pieces every Settings page is made of, on Apple's layout: grouped boxes of rows, each "name and help |
// controls", with controls of one height and the type of the sidebar (15px names, 14px everything else).
import type { ReactNode } from "react";
import { Button as SharedButton, type ButtonVariant } from "../components/Button";
import { InfoTip } from "../components/InfoTip";

/** A titled box of rows; `about` is a line under the title, `tip` a short explanation behind an ⓘ beside it. */
export function Group({ title, about, tip, children }: { title?: string; about?: string; tip?: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      {title && (
        <h3 className="flex items-center gap-1.5 px-1 text-title font-semibold text-bright">
          {title}{tip && <InfoTip text={tip} label={`About ${title}`} />}
        </h3>
      )}
      {about && <p className="px-1 text-body text-muted">{about}</p>}
      {(title || about) && <div className="h-2" />}
      <div className="divide-y divide-border rounded-xl border border-border bg-panel">{children}</div>
    </section>
  );
}

/** A settings row: the name (with its help behind an ⓘ) on the left, the controls on the right, centred on each
 *  other. */
export function Field({ name, help, disabled = false, children }: { name: ReactNode; help?: string; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className={`flex min-h-12 items-center gap-6 px-4 py-3 ${disabled ? "opacity-55" : ""}`}>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-title text-bright">
        {name}{help && <InfoTip text={help} label={typeof name === "string" ? `About ${name}` : "About this setting"} />}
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
const VARIANT_OF: Record<Tone, ButtonVariant> = { plain: "secondary", primary: "primary", danger: "danger" };

/** The height every control on a row has, so they line up. */
const CONTROL = "h-8 rounded-lg text-body";

/** Settings' buttons are the window's buttons (components/Button). */
export function Button({ tone = "plain", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return <SharedButton variant={VARIANT_OF[tone]} {...rest} />;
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
