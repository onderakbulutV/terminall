// The session timeline: what Claude Code and Codex sessions and the terminals did, as one searchable list,
// newest first. collect() gathers plain values; finish() sorts, searches and cuts them, and needs no lock.
import { collect, type Collected, type MissingHistory, type TimelineMeta } from "./collect";
import type { Entry } from "./entry";
import { dayMonthHm, hms, sameDay, stamp } from "./localTime";
import { matches, parseQuery } from "./query";
import type { TimelineSource } from "./source";

export const LIMIT = 300;   // entries returned at most (newest first); the counts say how many matched

/** An entry as the window shows it, with its time written out. */
export interface EntryView extends Entry {
  time: string;    // "14:05:09" today, "12.12 09:30" before
  stamp: string;   // "2026-12-13 14:05:09"
}

export interface Timeline {
  title: string;
  scope: "row" | "all";
  meta: TimelineMeta | null;
  hours: number;
  total: number;
  matched: number;
  entries: EntryView[];
  missing: MissingHistory[];
  notes: string[];
}

function view(e: Entry, now: number): EntryView {
  return { ...e, time: sameDay(now, e.ts) ? hms(e.ts) : dayMonthHm(e.ts), stamp: stamp(e.ts) };
}

/** Sorts, searches and cuts what collect() gathered. */
export function finish(collected: Collected, query = "", limit = LIMIT): Timeline {
  const entries = [...collected.entries].sort((a, b) => b.ts - a.ts);
  const q = parseQuery(query);
  const found = q.words.length || q.kinds.size ? entries.filter((e) => matches(e, q)) : entries;
  return {
    title: collected.title,
    scope: collected.scope,
    meta: collected.meta,
    hours: collected.hours,
    total: entries.length,
    matched: found.length,
    entries: found.slice(0, limit).map((e) => view(e, collected.now)),
    missing: collected.missing,
    notes: collected.notes,
  };
}

/** The timeline of one row (`key`) or of everything (null). */
export function buildTimeline(source: TimelineSource, key: string | null, query = "", limit = LIMIT): Timeline {
  return finish(collect(source, key), query, limit);
}
