// The window's one drop-down for a choice (components/Menu is the one for actions): the size, corner and type of its
// buttons, with its own arrow instead of the system's, so a choice looks the same everywhere, Settings included. The
// focus shows inside its border, so nothing around it can cut it off.
import type { SelectHTMLAttributes } from "react";
import { ChevronIcon } from "./icons";

export function Select({ className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`relative inline-flex min-w-0 ${className}`}>
      <select {...rest}
        className="h-8 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-border bg-bar py-0 pr-8 pl-3 text-body text-bright outline-none transition-colors hover:border-border-focus focus-visible:border-accent focus-visible:shadow-[inset_0_0_0_1px_var(--color-accent)] disabled:cursor-default disabled:opacity-60">
        {children}
      </select>
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"><ChevronIcon open className="size-3.5" /></span>
    </span>
  );
}
