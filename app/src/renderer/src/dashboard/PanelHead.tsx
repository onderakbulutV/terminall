import type { ReactNode } from "react";
import { ChevronIcon } from "../components/icons";

/** A small text button in a panel's header (Only selected, Git diff, Timeline…). */
export const HEAD_BUTTON = "cursor-pointer rounded-md px-2 py-0.5 text-body text-muted hover:bg-row-hover hover:text-bright";

/** Every overview panel's header, alike: its title (semibold), what it adds in secondary text (a count, a legend),
 *  and its buttons on the right. With `fold`, the title is a disclosure button: a chevron that turns as the panel
 *  opens and closes. Where there isn't room for all of it, the added text gives way first. */
export function PanelHead({ title, extra, actions, fold, divider = true }: {
  title: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  fold?: { open: boolean; toggle(): void; controls: string; label: string };
  /** The line under the header (none while its panel is folded). */
  divider?: boolean;
}) {
  const heading = (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
      <span className="min-w-0 truncate text-title font-semibold text-bright">{title}</span>
      {extra && <span className="flex min-w-0 shrink-[999] items-center overflow-hidden gap-2.5 text-body text-muted">{extra}</span>}
    </span>
  );
  return (
    <header className={`flex h-10 shrink-0 items-center justify-between gap-3 px-3 ${divider ? "border-b border-border" : ""}`}>
      {fold ? (
        <button type="button" onClick={fold.toggle} aria-expanded={fold.open} aria-controls={fold.controls} title={fold.label}
          className="-ml-1.5 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-row-hover">
          <ChevronIcon open={fold.open} className="size-4 shrink-0 text-muted" />
          {heading}
        </button>
      ) : heading}
      {actions && <span className="flex shrink-0 items-center gap-1">{actions}</span>}
    </header>
  );
}
