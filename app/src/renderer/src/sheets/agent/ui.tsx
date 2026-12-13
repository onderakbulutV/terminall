// Small pieces the agent sheet shares: buttons, a two-click button, line icons, a switch and a growing text field.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { buttonClass } from "../../components/Button";
import { CheckIcon, ChevronIcon, CloseIcon, DownIcon, ForwardIcon, InfoIcon, ListIcon, PlusIcon } from "../../components/icons";

/** The window's buttons (components/Button): `primary` for the one thing to do, `quiet` for a minor action. */
export function Button({ children, onClick, primary = false, quiet = false, small = false, disabled = false, title, className = "" }: {
  children: ReactNode; onClick(): void; primary?: boolean; quiet?: boolean; small?: boolean; disabled?: boolean; title?: string; className?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className={buttonClass(primary ? "primary" : quiet ? "ghost" : "secondary", small ? "sm" : "md", className)}>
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
      className={buttonClass(armed ? "danger" : "secondary", small ? "sm" : "md")}>
      {armed ? ask : label}
    </button>
  );
}

const ICONS = {
  check: CheckIcon, close: CloseIcon, chevron: ChevronRight, plus: PlusIcon, list: ListIcon, info: InfoIcon, down: DownIcon,
  forward: ForwardIcon,
};
export type IconName = keyof typeof ICONS;

/** A small icon from the app's icon library, by name. */
export const Icon = ({ name, className = "" }: { name: IconName; className?: string }) => {
  const Mark = ICONS[name];
  return <Mark className={`inline-block size-4 shrink-0 ${className}`} />;
};

function ChevronRight({ className }: { className?: string }) {
  return <ChevronIcon open={false} className={className} />;
}

export function IconButton({ name, label, onClick, pressed }: { name: IconName; label: string; onClick(): void; pressed?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} aria-pressed={pressed}
      className={buttonClass("ghost", "sm", "w-7 px-0")}>
      <Icon name={name} />
    </button>
  );
}

/** An on/off switch. */
export function Switch({ on, onChange, label, disabled = false }: { on: boolean; onChange(on: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-default disabled:opacity-50 ${on ? "bg-accent" : "bg-border-focus"}`}>
      <span className={`absolute top-[2px] size-[18px] rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-[2px]"}`} />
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

export const INPUT = "min-w-0 rounded-lg border border-border bg-bar px-2.5 py-1.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent disabled:opacity-60";
export const LABEL = "text-body font-medium text-muted";
export const PRE = "max-h-60 overflow-auto rounded-md border border-border bg-bar px-2 py-1.5 font-mono text-body whitespace-pre-wrap text-text";
export const PILL = "rounded-full border border-border px-2 text-body text-muted";
