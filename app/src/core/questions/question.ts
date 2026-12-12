// A question Claude Code (or Codex) shows on screen: what it asks, its choices, and where the cursor is.
import { createHash } from "node:crypto";

export const AGENT_LABEL: Record<string, string> = { claude: "Claude", codex: "Codex" };

/** Rows that open a text field: their text is sent with the choice. */
const FREE_TEXT = ["Type something", "Tell Claude what to change"];

export interface Row {
  number: number | null;   // null for an unnumbered row (a multi-select's "Submit")
  label: string;
  detail: string[];
  unavailable: string;     // why terminALL can't pick this row ("" = it can); only Codex's parser sets it
}

export interface Question {
  context: string[];       // what the question box shows above the choices, decoration removed
  rows: Row[];
  cursor: number;          // index of the row the cursor (❯) is on
  hint: string;            // the line under the menu ("Enter to select · …", "Esc to cancel · …")
  agent: string;           // whose parser read it: "claude" or "codex"
  kind: string;            // Codex: "command", "network", "edits", "question", … ("" when not recognised)
  note: string;            // Codex: why none of it can be answered from terminALL ("" when some of it can)
}

export const makeRow = (number: number | null, label: string): Row => ({ number, label, detail: [], unavailable: "" });

/** Does picking this row also need text from the user? */
export const takesText = (row: Row): boolean => FREE_TEXT.some((p) => row.label.startsWith(p));

/** "2. Yes", or the label alone for an unnumbered row. */
export const rowTitle = (row: Row): string => (row.number !== null ? `${row.number}. ${row.label}` : row.label);

/** The box's first line, as a heading. */
export const questionTitle = (q: Question): string => q.context[0] ?? "Claude is asking";

/** The question itself: the last line of text above the choices. */
export const questionPrompt = (q: Question): string => q.context[q.context.length - 1] ?? "";

/** Identifies the question and its choices (not where the cursor is): an answer is sent only while the
 *  screen still shows the same fingerprint. */
export function fingerprint(q: Question): string {
  const parts = [...q.context, ...q.rows.map((r) => rowTitle(r) + "|" + r.detail.join(" "))];
  return createHash("sha1").update(parts.join("\n"), "utf8").digest("hex").slice(0, 16);
}

/** Can terminALL pick a choice in this question? Claude Code's questions, yes. A Codex prompt only when
 *  Codex's own parser read it and left at least one of its choices pickable. */
export function answerable(agent: string, q: Question): boolean {
  if (agent === "claude") return true;
  return q.agent === agent && q.rows.some((r) => !r.unavailable);
}
