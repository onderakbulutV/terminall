import { useEffect, useRef, type RefObject } from "react";
import type { Timeline } from "@shared/timeline";
import { TimelineEntry } from "./TimelineEntry";
import { TimelineNotes } from "./TimelineNotes";
import { emptyText, timelineSub } from "./timelineLogic";

interface Props {
  timeline: Timeline;
  active: number;
  open: Set<string>;
  /** Set when the highlighted entry should be scrolled into view after this draw (a key moved it). */
  scrollNext: RefObject<boolean>;
  onToggle(index: number): void;
}

/** The counts, the row's details and notes, and the entries. */
export function TimelineList({ timeline, active, open, scrollNext, onToggle }: Props) {
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!scrollNext.current) return;
    scrollNext.current = false;
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  });

  return (
    <>
      <p className="text-[11px] text-faint">{timeline.title} · {timelineSub(timeline)}</p>
      <TimelineNotes timeline={timeline} />
      <ol ref={list} className="rounded-lg border border-border">
        {timeline.entries.map((x, i) => (
          <TimelineEntry key={x.id} entry={x} active={i === active} open={open.has(x.id)} onToggle={() => onToggle(i)} />
        ))}
        {!timeline.entries.length && <li className="px-3 py-2 text-xs text-muted">{emptyText(timeline)}</li>}
      </ol>
    </>
  );
}
