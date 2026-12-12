// A report's period (local midnight to midnight), and what each session did in it.
import type { Session } from "../claude/session";
import type { ToolEvent } from "../claude/transcript";

/** Edits in these folders are Claude Code's scratch files, not the project's. */
export const SCRATCH_PREFIXES = ["/private/tmp/claude-", "/tmp/claude-"];

const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/** Local midnight to midnight for "today" or YYYY-MM-DD. Throws for anything else. */
export function dayBounds(day: string, now: number): [number, number] {
  let date: Date;
  if (day === "today") {
    const d = new Date(now * 1000);
    date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  } else {
    const m = DATE.exec(day);
    if (!m) throw new Error(`not a date: ${day}`);
    const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
    date = new Date(y, mo, d);
    if (date.getMonth() !== mo || date.getDate() !== d) throw new Error(`not a date: ${day}`);
  }
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return [date.getTime() / 1000, next.getTime() / 1000];
}

/** The smallest and largest value (Infinity and -Infinity when there are none); safe for long lists. */
export const earliest = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
export const latest = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity);

const within = (ts: number, start: number, end: number) => start <= ts && ts < end;

/** When the session's messages in the period were written. */
export function replyTimes(s: Session, start: number, end: number): number[] {
  return s.transcripts.flatMap((t) => [...t.msgs.values()].map((m) => m.ts)).filter((ts) => within(ts, start, end));
}

/** The prompts typed into the session's main conversation during the period. */
export function promptsIn(s: Session, start: number, end: number): ToolEvent[] {
  return (s.main?.events ?? []).filter((e) => e.kind === "prompt" && within(e.ts, start, end));
}

/** The files the session edited during the period, sorted, scratch files left out. */
export function editedFiles(s: Session, start: number, end: number): string[] {
  const paths = s.transcripts.flatMap((t) => t.edits)
    .filter((e) => within(e.ts, start, end) && !SCRATCH_PREFIXES.some((p) => e.path.startsWith(p)))
    .map((e) => e.path);
  return [...new Set(paths)].sort();
}

/** The session's failed tool calls during the period. */
export function failuresIn(s: Session, start: number, end: number): ToolEvent[] {
  return s.transcripts.flatMap((t) => t.events).filter((e) => e.error && e.kind === "tool" && within(e.ts, start, end));
}

/** Folders the session's tools worked in during the period. */
export function dirsIn(s: Session, start: number, end: number): string[] {
  return s.transcripts.flatMap((t) => [...t.dirs].filter(([, ts]) => within(ts, start, end)).map(([dir]) => dir));
}
