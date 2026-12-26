import type { RefObject } from "react";
import { hasToken, KIND_FILTERS, SEARCH_PLACEHOLDER } from "./timelineLogic";

interface Props {
  query: string;
  all: boolean;
  search: RefObject<HTMLInputElement | null>;
  onQuery(query: string): void;
  onScope(all: boolean): void;
  onFilter(token: string): void;
}

const button = (on: boolean) =>
  `cursor-pointer rounded-md border px-2 py-0.5 text-body ${on ? "border-accent/60 bg-accent/15 text-bright" : "border-border text-muted hover:text-bright"}`;

/** The search field, this row / all sessions, and the kind filters. */
export function TimelineControls({ query, all, search, onQuery, onScope, onFilter }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={search} type="text" spellCheck={false} value={query} placeholder={SEARCH_PLACEHOLDER}
        aria-label="Search the timeline" onChange={(e) => onQuery(e.target.value)}
        className="min-w-80 flex-1 rounded-md border border-border bg-bg px-3 py-1.5 text-sm text-bright outline-none placeholder:text-faint focus:border-border-focus" />
      <span className="flex gap-1">
        {([["This row", false], ["All sessions", true]] as const).map(([label, scope]) => (
          <button key={label} type="button" className={button(all === scope)} onClick={() => onScope(scope)}>{label}</button>
        ))}
      </span>
      <span className="flex flex-wrap gap-1">
        {KIND_FILTERS.map(([label, token]) => (
          <button key={token} type="button" className={button(hasToken(query, token))} onClick={() => onFilter(token)}>{label}</button>
        ))}
      </span>
    </div>
  );
}
