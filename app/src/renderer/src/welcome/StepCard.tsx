import type { ReactNode } from "react";
import { CheckIcon } from "../components/icons";

/** One step: its number (a check once it is done), its name and, while it is open, what to do in it. */
export function StepCard({ n, title, about, done, summary, open, onOpen, children }: {
  n: number; title: string; about: string; done: boolean; summary: string; open: boolean; onOpen(): void; children: ReactNode;
}) {
  return (
    <li className={`rounded-xl border bg-panel ${open ? "border-border-focus" : "border-border"}`}>
      <button type="button" onClick={onOpen} aria-expanded={open} aria-current={open ? "step" : undefined}
        className="flex w-full cursor-pointer items-center gap-3.5 rounded-xl px-5 py-4 text-left">
        <span className={`grid size-7 shrink-0 place-items-center rounded-full text-body font-semibold ${
          done ? "bg-ok/15 text-ok" : open ? "bg-accent text-bg" : "border border-border-focus text-muted"}`}>
          {done ? <CheckIcon className="size-4" /> : n}
        </span>
        <span className="min-w-0 flex-1 text-title font-semibold text-bright">{title}</span>
        {summary && <span className="max-w-[50%] truncate text-body text-muted">{summary}</span>}
      </button>
      {open && (
        <div className="px-5 pb-5 pl-[3.875rem]">
          <p className="mb-4 text-body text-muted">{about}</p>
          {children}
        </div>
      )}
    </li>
  );
}
