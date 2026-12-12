import { describe, expect, it } from "vitest";
import { parseQuestion } from "../questions/parse";
import { answerable, fingerprint, rowTitle, type Question } from "../questions/question";
import { parseCodexQuestion } from "./questions";
import {
  ANSWERED, CODEX_APPROVAL, CODEX_IDLE, COMMAND, EDITS, HIDDEN, NETWORK, NOTES_OPEN, PERMISSIONS, QUESTION, QUOTED,
  TWO_QUESTIONS, TYPED,
} from "./screenFixtures";

/** Reads a screen that must hold a prompt (an unknown menu with Claude Code's parser, as the app does). */
function read(screen: string): Question {
  const q = parseCodexQuestion(screen, parseQuestion);
  if (!q) throw new Error("no prompt on screen");
  return q;
}

const picks = (q: Question) => q.rows.map((r) => !r.unavailable);

describe("parseCodexQuestion", () => {
  it("reads a command approval in a narrow window", () => {
    const q = read(COMMAND);
    expect([q.agent, q.kind, q.cursor]).toEqual(["codex", "command", 0]);
    expect(q.context[0]).toBe("Would you like to run the following command?");
    expect(q.context[q.context.length - 1]).toBe("$ touch notes.txt");
    expect(q.context).not.toContain("▸ Running touch notes.txt");      // the progress line belongs to the conversation
    expect(q.rows.map(rowTitle)).toEqual([
      "1. Yes, proceed (y)",
      "2. Yes, and don't ask again for commands that start with `touch notes.txt` (p)",   // its wrapped "(p)" too
      "3. No, and tell Codex what to do differently (esc)"]);
    expect(picks(q)).toEqual([true, false, true]);                       // one-time only
    expect(q.rows[1].unavailable).toContain("from now on");
    expect(answerable("codex", q)).toBe(true);
  });

  it("still reads the older command screen", () => {
    const q = read(CODEX_APPROVAL);
    expect([q.kind, q.rows[0].label]).toEqual(["command", "Yes, proceed (y)"]);
    expect(picks(q)).toEqual([true, false, true]);
  });

  it("reads a file-change approval", () => {
    const q = read(EDITS);
    expect(q.kind).toBe("edits");
    expect(q.context.slice(1)).toEqual(["Description: Apply proposed file edits", "Destination: /tmp/proj/notes.txt"]);
    expect(picks(q)).toEqual([true, false, true]);
  });

  it("reads a network approval", () => {
    const q = read(NETWORK);
    expect(q.kind).toBe("network");
    expect(picks(q)).toEqual([true, false, false, true]);
  });

  it("knows choices by label, not by row", () => {
    const swapped = COMMAND.replace("1. Yes, proceed (y)", "1. Yes, and don't ask again for this command in this session (a)");
    expect(picks(read(swapped))).toEqual([false, false, true]);
    const renamed = COMMAND.replace("3. No, and tell Codex what to do differently (esc)", "3. Maybe later (m)");
    expect(picks(read(renamed))).toEqual([true, false, false]);
  });

  it("recognises a permissions prompt but leaves it to its window", () => {
    const q = read(PERMISSIONS);
    expect(q.kind).toBe("permissions");
    expect(picks(q)).toEqual([false, false, false, false]);
    expect(answerable("codex", q)).toBe(false);
    expect(q.note).not.toBe("");
  });

  it("leaves unfamiliar keys to its window", () => {
    const q = read(COMMAND.replace("Press enter to confirm", "Press space to confirm"));
    expect(q.kind).toBe("command");
    expect(answerable("codex", q)).toBe(false);
  });

  it("reads a question with options", () => {
    const q = read(QUESTION);
    expect([q.kind, q.cursor]).toEqual(["question", 0]);
    expect(q.context).toEqual(["Question 1/1", "Which colour do you prefer?"]);   // not the prompt above it
    expect(q.rows.map((r) => [r.label, r.detail])).toEqual([
      ["Red (Recommended)", ["Select red."]], ["Green", ["Select green."]], ["Blue", ["Select blue."]],
      ["None of the above", ["Optionally, add details in notes (tab)"]]]);
    expect(picks(q)).toEqual([true, true, true, false]);                 // its Enter opens a notes field
  });

  it("fingerprints the question, not the cursor, the count or the countdown", () => {
    const q = read(QUESTION);
    const moved = QUESTION.replace("  › 1. Red", "    1. Red").replace("    3. Blue", "  › 3. Blue");
    expect(read(moved).cursor).toBe(2);
    expect(fingerprint(read(moved))).toBe(fingerprint(q));
    const ticking = QUESTION.replace("(1 unanswered)", "(1 unanswered) · auto-resolves in 0m 59s");
    expect(fingerprint(read(ticking))).toBe(fingerprint(q));
    expect(fingerprint(read(QUESTION.replace("Which colour", "Which shape")))).not.toBe(fingerprint(q));
    expect(fingerprint(read(COMMAND.replaceAll("notes.txt", "other.txt")))).not.toBe(fingerprint(read(COMMAND)));
    expect(fingerprint(q)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("reads a wrapped question footer", () => {
    const wrapped = QUESTION.replace("  tab to add notes | enter to submit answer | esc to interrupt",
      "  tab to add notes | enter to submit answer |\n  esc to interrupt");
    expect(picks(read(wrapped))).toEqual([true, true, true, false]);
  });

  it.each([
    [TWO_QUESTIONS, "several questions"], [TYPED, "typed answer"], [NOTES_OPEN, "more than"], [HIDDEN, "aren't all visible"],
  ])("leaves a question it can't answer to its window (%#)", (screen, why) => {
    const q = read(screen);
    expect(q.kind).toBe("question");
    expect(answerable("codex", q)).toBe(false);
    expect(q.note).toContain(why);
  });

  it("still counts an unknown Codex menu as a prompt, with nothing to pick", () => {
    const unknown = COMMAND.replace("Would you like to run the following command?", "Allow this tool to continue?");
    expect(parseCodexQuestion(unknown)).toBeNull();                      // without another parser to read it
    const q = read(unknown);
    expect([q.agent, q.kind]).toEqual(["codex", ""]);
    expect(q.rows.length).toBeGreaterThan(0);
    expect(answerable("codex", q)).toBe(false);
    expect(q.note).toContain("doesn't know");
  });

  it.each([ANSWERED, QUOTED, CODEX_IDLE, "", "just some text\n"])("finds no prompt (%#)", (screen) => {
    expect(parseCodexQuestion(screen, parseQuestion)).toBeNull();
  });

  it("never answers a prompt Claude Code's parser read", () => {
    const q = parseQuestion(COMMAND);
    expect(q).not.toBeNull();
    expect(q && answerable("codex", q)).toBe(false);
    expect(parseCodexQuestion(COMMAND)?.agent).toBe("codex");
  });
});
