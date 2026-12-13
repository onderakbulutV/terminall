// Reading the input line at the bottom of a Claude Code or Codex screen, as terminALL's Python app did
// (messaging.py): where it is, whether a menu is open instead, and what text waits on it. Pure functions over the
// screen's text.

export const INPUT_MARKS = ["❯", "›"];          // the start of Claude Code's and Codex's input line
/** What an empty input line shows: Codex's placeholder, and Claude's while messages wait in its queue. */
export const EMPTY_HINTS = ["Ask Codex to do anything", "Press up to edit queued messages"];
const CLAUDE_HINT = /^Try ["“].*["”]$/u;          // what an empty Claude Code input line suggests
/** Claude shows a long paste as this pill instead of the text itself, so the text can't be found on screen. */
export const PASTE_PILL = /\[Pasted (?:text #\d+(?: \+\d+ lines?)?|Content \d+ chars)\]/u;
const MENU_LINE = /^\s*[❯›]\s*\d+\./u;

/** Empties a Claude Code or Codex input box without submitting it: Ctrl+N down to its last line, Ctrl+E to the end
 *  of that line, then Ctrl+U and Backspace once per line. Never Ctrl+C (an interrupt, or Codex quits). A box showing
 *  more than CLEAR_LINES lines takes several bursts, up to CLEAR_PASSES. */
export const CLEAR_LINES = 10;
export const CLEAR_INPUT = "\x0e".repeat(CLEAR_LINES) + "\x05" + "\x15\x7f".repeat(CLEAR_LINES + 2);
export const CLEAR_PASSES = 6;

export type LineState = "none" | "menu" | "empty" | "text";

const squeeze = (text: string): string => text.replace(/\xa0/g, " ").split(/\s+/).filter(Boolean).join(" ");
const nospace = (text: string): string => text.split(/\s+/).join("");
const isRule = (line: string): boolean => {
  const s = line.trim();
  return s.startsWith("⏵") || s.startsWith("───") || [...s].every((ch) => ch === "─" || ch === " ");
};
const stripMarks = (text: string): string => text.replace(/^[❯›]+/u, "");

/** The non-blank lines of the screen's last 80, and where the last input mark is (-1 when none). */
function bottom(screen: string): { lines: string[]; idx: number } {
  const lines = screen.split(/\r?\n/).slice(-80).filter((ln) => ln.trim());
  let idx = -1;
  lines.forEach((ln, i) => {
    if (INPUT_MARKS.some((m) => ln.trimStart().startsWith(m))) idx = i;
  });
  return { lines, idx };
}

/** The input line and the lines it wraps onto: up to the box's rule, or Codex's footer ("model · folder"). */
function inputTail(lines: string[], idx: number): string[] {
  const tail: string[] = [];
  for (const ln of lines.slice(idx, idx + 8)) {
    if (isRule(ln) || (tail.length && ln.includes(" · "))) break;
    tail.push(ln);
  }
  return tail;
}

/** The state of the input line, and what is on it (spaces collapsed). */
export function readInputLine(screen: string): { state: LineState; text: string } {
  const { lines, idx } = bottom(screen);
  if (idx < 0) return { state: "none", text: "" };
  if (MENU_LINE.test(lines[idx])) return { state: "menu", text: lines[idx].trim() };
  const text = stripMarks(squeeze(inputTail(lines, idx).join(" "))).trim();
  if (!text || EMPTY_HINTS.includes(text) || CLAUDE_HINT.test(text)) return { state: "empty", text: "" };
  return { state: "text", text };
}

/** All the input box shows, line by line, down to the rule or footer under it. */
export function inputBoxText(screen: string): string {
  const { lines, idx } = bottom(screen);
  const out: string[] = [];
  for (const ln of idx >= 0 ? lines.slice(idx) : []) {
    if (isRule(ln)) break;
    out.push(ln.trim());
  }
  return out.join("\n");
}

/** How many lines the input box shows (0: none found). */
export function inputBoxLines(screen: string): number {
  const { lines, idx } = bottom(screen);
  if (idx < 0) return 0;
  let n = 0;
  for (const ln of lines.slice(idx)) {
    if (isRule(ln) || (n && ln.includes(" · "))) break;
    n++;
  }
  return n;
}

/** Is `text` waiting on the input line? ok, or why not ("input line is empty…" when it has nothing on it). */
export function inputLineHas(screen: string, text: string): { ok: boolean; why: string } {
  const { lines, idx } = bottom(screen);
  if (idx < 0) return { ok: false, why: "input line not found" };
  const tail = inputTail(lines, idx);
  let onScreen = stripMarks(nospace(tail.join("")));
  if (EMPTY_HINTS.some((h) => onScreen === nospace(h))) onScreen = "";
  const want = [...nospace(text)].slice(0, 40).join("");
  if (want && onScreen.includes(want)) return { ok: true, why: "" };
  if (want && PASTE_PILL.test(squeeze(tail.join(" ")))) return { ok: true, why: "" };
  if (MENU_LINE.test(lines[idx])) return { ok: false, why: "a menu/prompt is open on screen" };
  if (!onScreen) return { ok: false, why: "input line is empty — the message may have already run" };
  return { ok: false, why: "the input line holds different text" };
}

/** Does the input line begin with `text` (or show it as a paste pill)? Other text in front of it fails. */
export function inputLineStartsWith(screen: string, text: string): boolean {
  const { state, text: shown } = readInputLine(screen);
  if (state !== "text") return false;
  if (new RegExp(`^${PASTE_PILL.source}$`, "u").test(shown)) return true;
  const want = [...nospace(text)].slice(0, 200).join("");
  return Boolean(want) && nospace(shown).startsWith(want);
}
