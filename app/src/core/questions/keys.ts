// The keys that answer a question, as a person would press them: arrows to the chosen row, its text as a
// bracketed paste (so the text can't press keys), then one Enter.
import type { Question } from "./question";

export const UP = "\x1b[A";
export const DOWN = "\x1b[B";
export const PASTE_START = "\x1b[200~";
export const PASTE_END = "\x1b[201~";
export const ENTER = "\r";

const UNPRINTABLE = /[\p{C}\p{Zl}\p{Zp}]|(?! )\p{Zs}/gu;

/** One line of plain text: line breaks and tabs become spaces, other control characters are dropped. */
export function cleanText(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(UNPRINTABLE, "").trim();
}

/** The keys that pick `row`, counted from where the cursor is, without the Enter. */
export function answerKeys(q: Question, row: number, text = ""): string {
  const moves = row - q.cursor;
  let keys = moves > 0 ? DOWN.repeat(moves) : UP.repeat(-moves);
  const clean = cleanText(text);
  if (clean) keys += PASTE_START + clean + PASTE_END;
  return keys;
}

/** Everything to write to the session's terminal to answer: the keys, then the Enter that confirms the row.
 *  (Terminal.app's `do script` added that Enter by itself; a terminal write adds nothing.) */
export function answerInput(q: Question, row: number, text = ""): string {
  return answerKeys(q, row, text) + ENTER;
}
