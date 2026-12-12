// Reads the question at the bottom of a Claude Code session's screen (permission prompts,
// AskUserQuestion, plan approval). Claude doesn't write a pending question to its transcript, so the
// screen is the only source. A question is recognised only when its numbered menu is the last thing on
// screen; anything else (an older menu above the input box, an unknown layout) is left alone.
import { makeRow, type Question, type Row } from "./question";

export const CURSORS = ["❯", "›"];                 // Claude Code's and Codex's menu cursor
const ROW = /^(\s*)([❯›]\s*)?(\d{1,2})\.\s+(\S.*)$/u;
const CHECKBOX = /^\[[ ✔✓xX×]\]\s/u;
/** Lines above a question that belong to the conversation, not to the question box. */
const TRANSCRIPT = ["⏺", "⎿", "❯", "›", "✻", "✶", "✳", "✢", "·", "*"];
const MAX_FOOTER_LINES = 4;     // hint lines (and the session name rule) allowed below the menu
const MAX_CONTEXT_LINES = 40;
const LINE_BREAKS = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/;

const startsWithAny = (text: string, prefixes: string[]) => prefixes.some((p) => text.startsWith(p));
const madeOf = (text: string, chars: string) => [...text].every((c) => chars.includes(c));
const indent = (line: string) => line.length - line.trimStart().length;
const startsWithCursor = (line: string) => startsWithAny(line.trimStart(), CURSORS);

/** A horizontal rule: three or more dashes of any kind. */
function isRule(line: string): boolean {
  const s = line.trim();
  return [...s].length >= 3 && madeOf(s, "─╌━-");
}

/** The screen's lines, trailing spaces and blank lines at the end removed. */
function screenLines(screen: string): string[] {
  const lines = screen.split(LINE_BREAKS).map((ln) => ln.trimEnd().replaceAll("\xa0", " "));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
}

/** The last line of the menu: its last numbered row and the indented lines under it. */
function menuEnd(lines: string[], lastRow: number, numCol: number): number {
  let end = lastRow;
  while (end + 1 < lines.length && lines[end + 1].trim() && indent(lines[end + 1]) > numCol && !ROW.test(lines[end + 1])) {
    end += 1;
  }
  return end;
}

/** The first line of the menu: rows, their indented continuation lines and rules between rows. */
function menuStart(lines: string[], lastRow: number, numCol: number): number {
  let start = lastRow;
  for (let j = lastRow - 1; j >= 0; j--) {
    const ln = lines[j];
    if (ROW.test(ln) || (ln.trim() && indent(ln) > numCol && !isRule(ln))) {
      start = j;
    } else if (isRule(ln) && j > 0 && lines[j - 1].trim() && (ROW.test(lines[j - 1]) || indent(lines[j - 1]) > numCol)) {
      continue;            // a rule inside the menu ("Chat about this" sits below one)
    } else {
      break;
    }
  }
  return start;
}

/** The menu's rows and the index of the row the cursor is on (null when no row has it). */
function readRows(menu: string[]): { rows: Row[]; cursor: number | null } {
  const rows: Row[] = [];
  let cursor: number | null = null;
  const checkboxes = menu.some((ln) => CHECKBOX.test(ROW.exec(ln)?.[4] ?? ""));
  for (const ln of menu) {
    const m = ROW.exec(ln);
    if (m) {
      if (m[2]) cursor = rows.length;
      rows.push(makeRow(Number(m[3]), m[4].trim()));
    } else if (isRule(ln)) {
      continue;
    } else if (startsWithCursor(ln) || (checkboxes && ln.trim() === "Submit")) {
      if (startsWithCursor(ln)) cursor = rows.length;
      rows.push(makeRow(null, ln.trim().replace(/^[❯›]+/u, "").trim()));
    } else if (rows.length) {
      rows[rows.length - 1].detail.push(ln.trim());
    }
  }
  return { rows, cursor };
}

/** The question box above the menu: up to its top rule (a plan sits between dashed rules inside it) or
 *  the conversation. */
function readContext(lines: string[], start: number): string[] {
  const above = lines.slice(Math.max(0, start - 200), start);
  const context: string[] = [];
  for (let k = above.length - 1; k >= 0; k--) {
    const s = above[k].trim();
    if (startsWithAny(s, TRANSCRIPT) || above[k].startsWith("•")) break;   // Codex's conversation starts at column 0
    if (s && madeOf(s, "─") && [...s].length >= 3) {
      const higher = above.slice(0, k).reverse().map((x) => x.trim()).find(Boolean) ?? "";
      if (!(higher && madeOf(higher, "╌"))) break;
    }
    if (s && !isRule(above[k])) context.push(s);
  }
  return context.slice(0, MAX_CONTEXT_LINES).reverse();
}

/** The question at the bottom of a Claude session's screen, or null. */
export function parseQuestion(screen: string): Question | null {
  const lines = screenLines(screen);
  const lastRow = lines.findLastIndex((ln) => ROW.test(ln));
  if (lastRow < 0) return null;
  const m = ROW.exec(lines[lastRow])!;
  const numCol = m[1].length + (m[2]?.length ?? 0);

  const end = menuEnd(lines, lastRow, numCol);
  // below the menu: only a few hint lines, and never another cursor (an input box under an old menu)
  const tail = lines.slice(end + 1).filter((ln) => ln.trim());
  if (tail.length > MAX_FOOTER_LINES || tail.some(startsWithCursor)) return null;

  const start = menuStart(lines, lastRow, numCol);
  const { rows, cursor } = readRows(lines.slice(start, end + 1));
  const numbers = rows.flatMap((r) => (r.number !== null ? [r.number] : []));
  if (cursor === null || numbers.some((n, i) => n !== i + 1)) return null;

  const hint = tail.find((ln) => !isRule(ln))?.trim() ?? "";
  return { context: readContext(lines, start), rows, cursor, hint, agent: "claude", kind: "", note: "" };
}
