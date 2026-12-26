import { useEffect, useRef, useState } from "react";
import type { SheetProps } from "../registry";
import { useDebounced } from "../useDebounced";
import { useQuery } from "../useQuery";
import { TimelineControls } from "./TimelineControls";
import { TimelineList } from "./TimelineList";
import { keepActive, moveActive, RELOAD_MS, SEARCH_DELAY_MS, toggleToken } from "./timelineLogic";

const PAGE = 10;

/** The selected row's prompts, replies, tool activity and errors (or every session's), searchable, asked again
 *  every three seconds. ↑/↓ move, Enter opens an entry, Tab switches this row / all, Esc clears the search, then
 *  closes. The highlighted entry and the open ones are kept by id across reloads. */
export function TimelineSheet({ args }: SheetProps) {
  const sid = typeof args.sid === "string" ? args.sid : null;
  const [all, setAll] = useState(args.all === true);
  const [query, setQuery] = useState(typeof args.query === "string" ? args.query : "");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const search = useDebounced(query, SEARCH_DELAY_MS);
  const loaded = useQuery("timeline", { sid, all, query: search }, RELOAD_MS);
  const searchField = useRef<HTMLInputElement>(null);
  const scrollNext = useRef(false);
  const entries = loaded.state === "ready" ? loaded.value.entries : [];
  const active = keepActive(entries, activeId, index);

  useEffect(() => searchField.current?.focus(), []);

  const highlight = (i: number, scroll = false) => {
    setIndex(i);
    setActiveId(entries[i]?.id ?? null);
    scrollNext.current = scroll;
  };
  const restart = () => {
    setIndex(0);
    setActiveId(null);
    searchField.current?.focus();
  };
  const changeQuery = (next: string) => {
    setQuery(next);
    restart();
  };
  const changeScope = (next: boolean) => {
    setAll(next);
    restart();
  };
  const toggle = (id: string) => setOpen((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = ({ ArrowDown: 1, ArrowUp: -1, PageDown: PAGE, PageUp: -PAGE } as Record<string, number>)[e.key];
    if (step) highlight(moveActive(active, step, entries.length), true);
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      if (entries[active]) {
        highlight(active, true);
        toggle(entries[active].id);
      }
    } else if (e.key === "Tab") changeScope(!all);
    else if (e.key === "Escape" && query) changeQuery("");   // the second Esc closes the view
    else return;                                         // everything else types into the search field
    e.preventDefault();
  };

  return (
    <div tabIndex={-1} onKeyDown={onKeyDown} className="mx-auto flex max-w-6xl flex-col gap-2 p-4 outline-none">
      <TimelineControls query={query} all={all} search={searchField} onQuery={changeQuery} onScope={changeScope}
        onFilter={(token) => changeQuery(toggleToken(query, token))} />
      {loaded.state === "loading" && <p className="text-body text-muted">Loading…</p>}
      {loaded.state === "error" && <p className="text-body text-err">{loaded.error}</p>}
      {loaded.state === "ready" && (
        <TimelineList timeline={loaded.value} active={active} open={open} scrollNext={scrollNext}
          onToggle={(i) => { highlight(i); toggle(entries[i].id); }} />
      )}
    </div>
  );
}
