// The Needs attention filter (n): the sessions table shows only the rows waiting for an answer or possibly stuck,
// plus a row whose typed text still waits for its second Enter, so it stays reachable. The Python viewmodel's
// sessions(attention=…) and the header button's wording. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";

export interface ShownSessions {
  rows: SessionRow[];
  /** The table's title. */
  title: string;
  /** Why the table is empty ("" when it isn't, or when the filter is off). */
  empty: string;
}

/** The rows the table shows. `count`: the sessions that need attention; `keep`: a row shown whatever the filter. */
export function shownSessions(rows: SessionRow[], attention: boolean, count: number, keep: string | null): ShownSessions {
  if (!attention) return { rows, title: "Sessions", empty: "" };
  const shown = rows.filter((r) => r.attention || r.sid === keep);
  return {
    rows: shown,
    title: `Sessions · needs attention: ${count}  (n: show all)`,
    empty: shown.length ? "" : "Nothing needs your attention right now — n shows every row",
  };
}

/** The Needs attention button's tip. */
export function attentionTitle(on: boolean, count: number): string {
  if (on) return "Showing only the rows that need you — show all (n)";
  return `${count} row${count === 1 ? "" : "s"} need${count === 1 ? "s" : ""} you — show only those (n)`;
}

/** What the toast says when the filter is turned on or off. */
export const attentionNotice = (on: boolean): string => on
  ? "Showing only the rows that need you (waiting for an answer or possibly stuck) · n: show all"
  : "Showing every row";

/** The palette's label for the filter. */
export const attentionLabel = (on: boolean): string =>
  "Needs attention: " + (on ? "show every row" : "only the rows that need you");

/** The row to select once the filter hides the selected one: the first shown (null: none). */
export function selectionAfterFilter(shown: SessionRow[], selected: string | null): string | null | undefined {
  if (selected !== null && shown.some((r) => r.sid === selected)) return undefined;     // unchanged
  return shown[0]?.sid ?? null;
}
