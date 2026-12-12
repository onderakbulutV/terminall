// Prompts Codex shows on screen, read from the text of its terminal, and which of their choices terminALL
// may pick. Checked against Codex 0.174.0. Each prompt is recognised by its own title at the top of the
// bottom pane and its own footer:
// - a command approval: "Would you like to run the following command?" … "Press enter to confirm or esc to cancel";
// - a network approval: "Do you want to approve network access to "host"?" (same footer);
// - a file-change approval: "Would you like to make the following edits?" (same footer);
// - a question: "Question 1/1 (1 unanswered)", its text, numbered options, "… | enter to submit answer | …".
// Of an approval only the one-time choices can be picked ("Yes, proceed", "No, …"), matched by their label,
// never by their row number. Of a question only a single question with plain options. Everything else stays
// in Codex's own window.
import { makeRow, type Question, type Row } from "../questions/question";
import { splitLines } from "./lines";

/** A screen parser: the prompt at the bottom of a screen, or null. */
export type ReadQuestion = (screen: string) => Question | null;

const ROW = /^(\s*)([❯›]\s*)?(\d{1,2})\.\s+(\S.*)$/;
const CURSORS = ["❯", "›"];
const QUESTION_TITLE = /^Question (\d+)\/(\d+)\b/;
const NETWORK_TITLE = /^Do you want to approve network access to ".+"\?$/;
const TITLES = new Map([
  ["Would you like to run the following command?", "command"],
  ["Would you like to make the following edits?", "edits"],
  ["Would you like to grant these permissions?", "permissions"],
  ["Submit with unanswered questions?", "unanswered"],
]);
const OTHER_TITLE = /^(Would you like to send input to .*terminal.*\?|Codex cannot display this form from .*)$/;
/** The one-time choices of each approval, by label (without the key in brackets after it). */
const ONE_TIME = new Map([
  ["command", ["Yes, proceed", "No, continue without running it", "No, and tell Codex what to do differently"]],
  ["network", ["Yes, just this once", "No, and tell Codex what to do differently"]],
  ["edits", ["Yes, proceed", "No, and tell Codex what to do differently"]],
]);
const LASTING = ["don't ask again", "for this session", "in this session", "for this conversation", "in the future"];
const OTHER_OPTION = "None of the above";
const KEY = /\s*\([^()]*\)$/;                  // "(y)", "(esc)": the key Codex shows after a choice
const DESCRIPTION_GAP = /\s{2,}/;              // a question's option and its description are columns
const HIDDEN_OPTIONS = /\boption \d+\/\d+\b/;
const FOOTER_WORDS = ["to confirm", "to cancel", "to submit", "to interrupt", "to go back"];
const MAX_FOOTER_LINES = 3;                    // a narrow window wraps the question footer

const indent = (line: string): number => line.length - line.trimStart().length;
const startsWithCursor = (line: string): boolean => CURSORS.some((c) => line.trimStart().startsWith(c));
const isRule = (line: string): boolean => {
  const chars = [...line.trim()];
  return chars.length >= 3 && chars.every((c) => "─╌━-".includes(c));
};

function kindOf(title: string): string | null {
  const known = TITLES.get(title);
  if (known) return known;
  if (NETWORK_TITLE.test(title)) return "network";
  if (QUESTION_TITLE.test(title)) return "question";
  if (OTHER_TITLE.test(title)) return "other";
  return null;
}

/** The prompt at the bottom of a Codex session's screen, or null. Its rows say which choices terminALL may
 *  pick (Row.unavailable). `readOther` reads a menu Codex's parser doesn't know (Claude Code's parser): it
 *  still counts as a prompt, with nothing in it to pick. */
export function parseCodexQuestion(screen: string, readOther?: ReadQuestion): Question | null {
  const lines = splitLines(screen).map((l) => l.trimEnd().replaceAll("\xa0", " "));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return null;

  // the footer: the last lines, below a blank line or the menu
  const end = lines.length;
  let k = end;
  while (k > 0 && end - k < MAX_FOOTER_LINES && lines[k - 1].trim() && !ROW.test(lines[k - 1]) && !startsWithCursor(lines[k - 1])) k -= 1;
  const footer = lines.slice(k, end).map((l) => l.trim());
  const hint = footer.join(" ");
  // the bottom pane: below the last line of the conversation (Codex writes those from column 0)
  let top = 0;
  for (let i = k - 1; i >= 0; i--) {
    if (lines[i].trim() && indent(lines[i]) === 0 && !ROW.test(lines[i])) {
      top = i + 1;
      break;
    }
  }
  let at = -1;
  for (let i = top; i < k && at < 0; i++) if (kindOf(lines[i].trim())) at = i;
  const lower = hint.toLowerCase();
  if (!footer.length || !FOOTER_WORDS.some((w) => lower.includes(w)) || lines.slice(k, end).some((l) => indent(l) === 0) || at < 0) {
    return unknownPrompt(screen, readOther);
  }

  const title = lines[at].trim();
  const kind = kindOf(title) ?? "";
  const { header, rows, cursor, rest } = readMenu(lines.slice(at + 1, k));
  if (kind === "question") splitDescriptions(rows);
  else joinWrapped(rows);
  const shownTitle = kind === "question" ? (QUESTION_TITLE.exec(title)?.[0] ?? title) : title;  // not the count: it changes
  const context = [shownTitle, ...header.filter((l) => l.trim() && !isRule(l)).map((l) => l.trim())];
  const q: Question = { context, rows, cursor: cursor ?? 0, hint, agent: "codex", kind, note: "" };
  mark(q, cursor !== null, rest.length > 0);
  return q;
}

/** The lines above the choices, the choices (with their wrapped lines), and what is left below them. */
function readMenu(body: string[]): { header: string[]; rows: Row[]; cursor: number | null; rest: string[] } {
  let i = 0;
  const header: string[] = [];
  while (i < body.length && !ROW.test(body[i])) header.push(body[i++]);
  const rows: Row[] = [];
  let cursor: number | null = null;
  let numCol: number | null = null;
  for (; i < body.length; i++) {
    const line = body[i];
    const m = ROW.exec(line);
    const col = m ? m[1].length + (m[2]?.length ?? 0) : -1;
    if (m && (numCol === null || numCol === col)) {
      numCol = col;
      if (m[2]) cursor = rows.length;
      rows.push(makeRow(Number(m[3]), m[4].trim()));
    } else if (rows.length && numCol !== null && line.trim() && indent(line) > numCol) {
      rows[rows.length - 1].detail.push(line.trim());       // a wrapped choice or its description
    } else {
      break;
    }
  }
  return { header, rows, cursor, rest: body.slice(i).filter((l) => l.trim()) };
}

/** A question's option and its description are two columns: "Red (Recommended)  Select red." */
function splitDescriptions(rows: Row[]): void {
  for (const r of rows) {
    const gap = DESCRIPTION_GAP.exec(r.label);
    if (!gap) continue;
    r.detail = [r.label.slice(gap.index + gap[0].length), ...r.detail];
    r.label = r.label.slice(0, gap.index);
  }
}

/** An approval's choice wraps in a narrow window: its lines make one label. */
function joinWrapped(rows: Row[]): void {
  for (const r of rows) {
    r.label = [r.label, ...r.detail].join(" ");
    r.detail = [];
  }
}

/** A menu terminALL doesn't know (it is still a prompt waiting for an answer): nothing in it can be picked. */
function unknownPrompt(screen: string, readOther?: ReadQuestion): Question | null {
  const q = readOther?.(screen) ?? null;
  if (!q) return null;
  const known: Question = { ...q, agent: "codex", kind: "" };
  block(known, "terminALL doesn't know this Codex prompt");
  return known;
}

function block(q: Question, why: string): void {
  q.note = why;
  for (const r of q.rows) r.unavailable = r.unavailable || why;
}

/** Sets which rows terminALL may pick, and q.note when it may pick none. */
function mark(q: Question, hasCursor: boolean, extra: boolean): void {
  const numbers = q.rows.map((r) => r.number);
  if (!q.rows.length) return block(q, q.kind === "question" ? "it asks for a typed answer" : "it has no choices to pick");
  if (!hasCursor || numbers.some((n, i) => n !== i + 1)) return block(q, "its choices aren't all visible on screen");
  if (extra) return block(q, "it shows more than terminALL can read");
  const oneTime = ONE_TIME.get(q.kind);
  const why = oneTime ? markApproval(q, oneTime) : q.kind === "question" ? markQuestion(q) : "terminALL doesn't answer this kind of Codex prompt yet";
  if (why) return block(q, why);
  if (q.rows.every((r) => r.unavailable)) q.note = "none of its choices can be picked from terminALL";
}

/** An approval's one-time choices can be picked; a reason when none of it can. */
function markApproval(q: Question, oneTime: string[]): string {
  if (!q.hint.toLowerCase().includes("enter to confirm")) return "its keys differ from the ones terminALL knows";
  for (const r of q.rows) {
    const label = r.label.replace(KEY, "").trim();
    if (oneTime.includes(label)) continue;
    r.unavailable = LASTING.some((w) => label.includes(w))
      ? "it changes what Codex asks from now on"
      : "terminALL doesn't know this choice";
  }
  return "";
}

/** A single question's plain options can be picked; a reason when none of it can. */
function markQuestion(q: Question): string {
  const hint = q.hint.toLowerCase();
  if (QUESTION_TITLE.exec(q.context[0])?.[2] !== "1") return "it is a form with several questions";
  if (HIDDEN_OPTIONS.test(hint)) return "not all of its choices fit on screen";
  if (!hint.includes("enter to submit answer")) return "its keys differ from the ones terminALL knows";
  for (const r of q.rows) if (r.label === OTHER_OPTION) r.unavailable = "it opens a notes field in Codex";
  return "";
}
