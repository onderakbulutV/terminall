// Small pieces the agent sheet shares: buttons, a two-click button, line icons, a switch and a growing text field.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

const BUTTON = "cursor-pointer rounded-md border disabled:cursor-default disabled:opacity-50";
const SIZE = { normal: "px-3 py-1 text-xs", small: "px-2 py-0.5 text-[11px]" };
const LOOK = {
  primary: "border-accent/50 bg-accent/15 text-bright hover:border-accent",
  plain: "border-border text-muted hover:border-border-focus hover:text-bright",
  armed: "border-warn/60 bg-warn/10 text-warn",
};

export function Button({ children, onClick, primary = false, small = false, disabled = false, title, className = "" }: {
  children: ReactNode; onClick(): void; primary?: boolean; small?: boolean; disabled?: boolean; title?: string; className?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className={`${BUTTON} ${SIZE[small ? "small" : "normal"]} ${LOOK[primary ? "primary" : "plain"]} ${className}`}>
      {children}
    </button>
  );
}

/** A button that acts on the second click within 4 seconds; the first one says what will happen. */
export function TwoClicks({ label, ask, act, small = true }: { label: string; ask: string; act(): Promise<void>; small?: boolean }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const click = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();                 // inside a chain's summary: doesn't open or close it
    if (!armed) {
      setArmed(true);
      timer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setBusy(true);
    await act();
    setBusy(false);
    setArmed(false);
  };
  return (
    <button type="button" disabled={busy} onClick={(e) => void click(e)}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); }}
      className={`${BUTTON} ${SIZE[small ? "small" : "normal"]} ${LOOK[armed ? "armed" : "plain"]}`}>
      {armed ? ask : label}
    </button>
  );
}

const PATHS = {
  check: "M3.5 8.5 6.5 11.5 12.5 4.5", close: "M4 4 12 12M12 4 4 12", chevron: "M6 3.5 10.5 8 6 12.5", plus: "M8 3v10M3 8h10",
  list: "M6 4.5h7M6 8h7M6 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01",
  info: "M8 7.2V11.5M8 4.6v.01M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z", down: "M8 3v10M3.5 8.5 8 13l4.5-4.5",
  forward: "M2.5 4 7 8l-4.5 4M8.5 4 13 8l-4.5 4",
};
export type IconName = keyof typeof PATHS;

/** A small line icon. */
export const Icon = ({ name, className = "" }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={`inline-block h-3.5 w-3.5 shrink-0 ${className}`}
    fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
    <path d={PATHS[name]} />
  </svg>
);

export function IconButton({ name, label, onClick, pressed }: { name: IconName; label: string; onClick(): void; pressed?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} aria-pressed={pressed}
      className="cursor-pointer rounded p-1 text-muted hover:bg-row-hover hover:text-bright aria-pressed:text-accent">
      <Icon name={name} />
    </button>
  );
}

/** An on/off switch. */
export function Switch({ on, onChange, label, disabled = false }: { on: boolean; onChange(on: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-4 w-7 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-default disabled:opacity-50 ${on ? "bg-accent" : "bg-border-focus"}`}>
      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-bright transition-all ${on ? "left-3.5" : "left-0.5"}`} />
    </button>
  );
}

export const GROW_CAP = 240;          // px: a field grows with its text up to this, then scrolls inside

/** Makes a textarea as tall as its text, up to GROW_CAP. */
export function useGrow(box: RefObject<HTMLTextAreaElement | null>, value: string): void {
  useEffect(() => {
    const area = box.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = Math.min(area.scrollHeight, GROW_CAP) + "px";
    area.style.overflowY = area.scrollHeight > GROW_CAP ? "auto" : "hidden";
  }, [box, value]);
}

export const INPUT = "min-w-0 rounded-md border border-border bg-bar px-2 py-1 text-xs text-bright outline-none placeholder:text-faint focus:border-accent disabled:opacity-60";
export const LABEL = "text-[11px] font-medium text-faint";
export const PRE = "max-h-60 overflow-auto rounded-md border border-border bg-bar px-2 py-1.5 font-mono text-[11px] whitespace-pre-wrap text-text";
export const PILL = "rounded-full border border-border px-1.5 text-[10px] text-muted";
