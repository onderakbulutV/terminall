// The compare view's choices (the Python window's showCompare): which two sessions it opens on, and how each is
// named in its list. DOM-free, so it is tested in node.
import { agentShort } from "@shared/agents";
import type { SessionRow } from "@shared/dashboard";

/** Turns shown per side: the last few, so both fit side by side. */
export const COMPARE_TURNS = 6;

export const NOTHING_TO_COMPARE = "Select a Claude Code or Codex session to compare";

/** The two sessions to open on: the selected row on the left (else the first), the first other one on the right. */
export function comparePair(rows: SessionRow[], selected: string | null): { left: string; right: string } | null {
  if (!rows.length) return null;
  const left = rows.some((r) => r.sid === selected) ? selected! : rows[0].sid;
  const right = (rows.find((r) => r.sid !== left) ?? rows[0]).sid;
  return { left, right };
}

/** A session in the lists: "api-refactor · Claude". */
export const compareLabel = (r: SessionRow): string => `${r.name} · ${agentShort(r.agent)}`;

/** The lists' choices: the rows, and a chosen session no longer among them (closed meanwhile) kept at the end. */
export function compareChoices(rows: SessionRow[], chosen: string[]): { sid: string; label: string }[] {
  const listed = rows.map((r) => ({ sid: r.sid, label: compareLabel(r) }));
  const gone = [...new Set(chosen)].filter((sid) => sid && !rows.some((r) => r.sid === sid));
  return [...listed, ...gone.map((sid) => ({ sid, label: "a session no longer listed" }))];
}
