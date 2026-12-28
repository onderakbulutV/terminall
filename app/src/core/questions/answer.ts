// Answering a question on a session's screen, in three pure steps the caller runs in order:
//   1. checkAnswer: before anything is sent (the session is open and waiting, the choice exists…);
//   2. confirmAnswer: on a fresh read of the screen right before sending, which must still show the question
//      the user saw; the arrows are counted from where the cursor is at that moment;
//   3. answerResult: on a read of the screen shortly after sending, to say what the answer did.
// Nothing here writes to a terminal: the caller writes the `input` that confirmAnswer returns.
import { agentShort } from "@shared/agents";
import { oneLine } from "@shared/format";
import { RAW_WAITING } from "../claude/session";
import { cleanText, answerInput } from "./keys";
import { answerable, fingerprint, rowTitle, takesText, type Question } from "./question";

/** The session being answered, as far as the checks need it. */
export interface AnswerTarget {
  name: string;
  agent: string;
  live: boolean;
  status: string;     // the raw status (RAW_WAITING while it asks)
  tty: string;        // "" or "-" when it has no terminal to write to
}

export type Severity = "info" | "warning" | "error";

export interface Notice {
  message: string;
  severity: Severity;
}

export type Checked = { ok: true; text: string; notice: Notice } | { ok: false; notice: Notice };

export type Confirmed =
  | { ok: true; input: string; picked: string }   // write `input`; `picked` is what the feed records
  | { ok: false; notice: Notice };

const refuse = (message: string, severity: Severity = "warning") => ({ ok: false as const, notice: { message, severity } });

/** What was picked: "3. No", or "3. Type something · “Purple”". */
const picked = (q: Question, row: number, text: string) => rowTitle(q.rows[row]) + (text ? ` · “${oneLine(text, 60)}”` : "");

/** Does this session wait for an answer, in a terminal terminALL can write to? */
export function isWaiting(s: AnswerTarget): boolean {
  return s.live && s.status === RAW_WAITING && s.tty !== "" && s.tty !== "-";
}

/** Step 1: may `row` of `seen` be answered now, and with which text? */
export function checkAnswer(s: AnswerTarget | null, seen: Question, row: number, text = ""): Checked {
  if (!s || !s.live || s.tty === "" || s.tty === "-") return refuse("The session is not open — not answered", "error");
  const label = agentShort(s.agent);
  if (!answerable(s.agent, seen)) {
    const why = seen.note ? ` (${seen.note})` : "";
    return refuse(`terminALL can't answer this ${label} prompt${why} — /focus opens its window`);
  }
  if (s.status !== RAW_WAITING) return refuse(`${s.name} is no longer waiting for an answer — not sent`);
  if (!Number.isInteger(row) || row < 0 || row >= seen.rows.length) return refuse("No such choice", "error");
  const choice = seen.rows[row];
  if (choice.unavailable) {
    return refuse(`“${rowTitle(choice)}” can't be picked from terminALL: ${choice.unavailable}. /focus opens its window`);
  }
  const clean = takesText(choice) ? cleanText(text) : "";
  if (takesText(choice) && !clean) return refuse(`“${rowTitle(choice)}” needs your text — not answered`);
  return { ok: true, text: clean, notice: { message: `→ ${s.name}: answering “${rowTitle(choice)}”…`, severity: "info" } };
}

/** Step 2: `current` is the question on a fresh read of the screen (null when there is none). `text` is the
 *  text checkAnswer returned. */
export function confirmAnswer(name: string, agent: string, seen: Question, current: Question | null, row: number,
  text: string): Confirmed {
  if (!current || fingerprint(current) !== fingerprint(seen) || !answerable(agent, current) || current.rows[row].unavailable) {
    return refuse(`${name}: the question on screen changed — not answered. Check it and pick again.`);
  }
  return { ok: true, input: answerInput(current, row, text), picked: oneLine(picked(seen, row, text), 80) };
}

/** Step 3: `after` is the question on the screen shortly after the answer was written. */
export function answerResult(name: string, seen: Question, after: Question | null, row: number, text: string): Notice {
  if (after && fingerprint(after) === fingerprint(seen)) {
    return { message: `${name}: sent “${rowTitle(seen.rows[row])}”, but the question is still on screen`, severity: "warning" };
  }
  return { message: `↵ ${name}: answered “${oneLine(picked(seen, row, text), 60)}”`, severity: "info" };
}
