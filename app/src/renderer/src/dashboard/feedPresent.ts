// The live feed's wording (the Python viewmodel's feed() and feed_line()): its title and empty text, and how a line
// for something terminALL did reads. DOM-free, so it is tested in node.
import type { FeedLine } from "@shared/dashboard";

/** The feed's title and why it is empty. `all`: every session's lines (else only the selected row's). */
export function feedHeading(lines: FeedLine[], all: boolean, now: number): { title: string; recent: number; empty: string } {
  const recent = lines.filter((l) => now - l.ts < 60).length;
  return {
    title: `Live feed · ${all ? "all" : "selected only"}`,
    recent,
    empty: all ? "Nothing in the feed yet — activity appears here as sessions work"
      : "No activity on the selected row in the last 3 hours  (f: show all)",
  };
}

const SENT: Record<string, { icon: string; verb: string }> = {
  dash: { icon: "✉", verb: "typed" },
  enter: { icon: "↵", verb: "submitted" },
  answer: { icon: "?", verb: "answered" },
};

/** A line for something terminALL did in a session ("✉ typed ━▶ api-refactor “…”"); null for any other line. */
export function sentLine(line: FeedLine): { icon: string; verb: string; text: string } | null {
  const sent = Object.hasOwn(SENT, line.kind) ? SENT[line.kind] : undefined;
  return sent ? { ...sent, text: line.text ? `“${line.text}”` : "" } : null;
}
