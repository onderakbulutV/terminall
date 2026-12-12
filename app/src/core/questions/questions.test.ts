import { describe, expect, it } from "vitest";
import { answerResult, checkAnswer, confirmAnswer, isWaiting, type AnswerTarget } from "./answer";
import { answerInput, answerKeys, cleanText, DOWN, ENTER, PASTE_END, PASTE_START, UP } from "./keys";
import { parseQuestion } from "./parse";
import { answerable, fingerprint, questionPrompt, questionTitle, rowTitle, takesText, type Question } from "./question";
import { ASK, CODEX_APPROVAL, CODEX_IDLE, MULTI, OLD_MENU_ABOVE_INPUT, PERMISSION, PLAN, TRUST } from "./screens";
import { parseFor, questionView } from "./view";

const parse = (screen: string): Question => {
  const q = parseQuestion(screen);
  if (!q) throw new Error("no question on screen");
  return q;
};
const titles = (q: Question) => q.rows.map(rowTitle);
const MOVED = PERMISSION.replace(" ❯ 1. Yes", "   1. Yes").replace("   3. No", " ❯ 3. No");

describe("parsing", () => {
  it("reads a permission prompt", () => {
    const q = parse(PERMISSION);
    expect(titles(q)).toEqual(["1. Yes", "2. Yes, and always allow access to", "3. No"]);
    expect(q.rows[1].detail).toEqual(["/tmp/project from this project"]);
    expect(q.cursor).toBe(0);
    expect(q.hint).toBe("Esc to cancel · Tab to amend");
    expect(questionTitle(q)).toBe("Bash command");
    expect(questionPrompt(q)).toBe("Do you want to proceed?");
    expect(q.context).toContain("│ touch /tmp/project/hello.txt");
    expect(q.rows.some(takesText)).toBe(false);
  });

  it("stops an AskUserQuestion at its box and keeps rows after the rule", () => {
    const q = parse(ASK);
    expect(titles(q)).toEqual(["1. Red", "2. Green", "3. Type something.", "4. Chat about this"]);
    expect(q.rows[0].detail).toEqual(["The colour red"]);
    expect(q.context).toEqual(["☐ Colour", "Which colour do you prefer?"]);   // not the prompt above the box
    expect(q.rows.map(takesText)).toEqual([false, false, true, false]);
  });

  it("counts a multi-select's unnumbered Submit row", () => {
    const q = parse(MULTI);
    expect(titles(q)).toEqual(["1. [✔] Honey", "2. [ ] Nuts", "3. [ ] Type something", "Submit", "4. Chat about this"]);
    expect(answerKeys(q, 4)).toBe(DOWN.repeat(4));
  });

  it("keeps a plan's steps as context, not choices", () => {
    const q = parse(PLAN);
    expect(q.rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(q.cursor).toBe(1);
    expect(q.context).toContain("1. Append the line to notes.txt.");
    expect(questionTitle(q)).toBe("Ready to code?");
    expect(takesText(q.rows[2])).toBe(true);
  });

  it("keeps bullets in a Claude plan in the question", () => {
    const plan = PLAN.replace(" 2. Check the file ends with it.", " • Check the file ends with it.");
    expect(parse(plan).context).toContain("• Check the file ends with it.");
  });

  it("reads a Codex approval with the shared parser", () => {
    const q = parse(CODEX_APPROVAL);
    expect(q.rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(q.cursor).toBe(0);
    expect(questionTitle(q)).toBe("Would you like to run the following command?");
    expect(questionPrompt(q)).toBe("$ curl -sI https://example.com");
    expect(q.hint).toBe("Press enter to confirm or esc to cancel");
  });

  it.each([OLD_MENU_ABOVE_INPUT, TRUST, CODEX_IDLE, "", "just some text\n"])("finds no question on %#", (screen) => {
    expect(parseQuestion(screen)).toBeNull();
  });

  it("reads a screen with Windows line ends and no-break spaces", () => {
    const q = parse(PERMISSION.replaceAll("\n", "\r\n").replace("   3. No", "\xa0\xa0 3. No"));
    expect(titles(q)).toEqual(["1. Yes", "2. Yes, and always allow access to", "3. No"]);
    expect(fingerprint(q)).toBe(fingerprint(parse(PERMISSION)));
  });

  it("fingerprints the question and its choices, not the cursor", () => {
    expect(fingerprint(parse(MOVED))).toBe(fingerprint(parse(PERMISSION)));
    expect(parse(MOVED).cursor).toBe(2);
    expect(fingerprint(parse(PERMISSION.replaceAll("hello.txt", "other.txt")))).not.toBe(fingerprint(parse(PERMISSION)));
    expect(fingerprint(parse(PERMISSION))).toMatch(/^[0-9a-f]{16}$/);
  });

  it("picks the parser by agent", () => {
    expect(parseFor("claude", PERMISSION)).not.toBeNull();
    expect(parseFor("codex", PERMISSION)).toBeNull();                      // no Codex parser given
    const codex = { ...parse(CODEX_APPROVAL), agent: "codex", kind: "command" };
    expect(parseFor("codex", CODEX_APPROVAL, () => codex)?.kind).toBe("command");
  });
});

describe("keys", () => {
  it("move from where the cursor is", () => {
    const q = parse(PLAN);                                   // the cursor is on row 2
    expect(answerKeys(q, 1)).toBe("");                       // the Enter alone picks it
    expect(answerKeys(q, 0)).toBe(UP);
    expect(answerKeys(q, 2, "use printf\x1b[201~\x03 instead\n")).toBe(DOWN + PASTE_START + "use printf[201~ instead" + PASTE_END);
  });

  it("end with the Enter when written to a terminal", () => {
    expect(answerInput(parse(PERMISSION), 2)).toBe(DOWN + DOWN + ENTER);
  });

  it("send text as one plain line", () => {
    expect(cleanText("  a\tb\r\nc\u2028d\u200be ")).toBe("a b  cde");
    expect(cleanText("ü 🙂\xa0x")).toBe("ü 🙂x");
  });
});

describe("answering", () => {
  const waiting: AnswerTarget = { name: "demo", agent: "claude", live: true, status: "waiting", tty: "ttys001" };

  it("answers only a session that is open and waiting", () => {
    const q = parse(PERMISSION);
    expect(isWaiting(waiting)).toBe(true);
    expect(isWaiting({ ...waiting, status: "idle" })).toBe(false);
    expect(isWaiting({ ...waiting, tty: "-" })).toBe(false);
    expect(checkAnswer(null, q, 0).notice.severity).toBe("error");
    expect(checkAnswer({ ...waiting, live: false }, q, 0).notice.message).toBe("The session is not open — not answered");
    expect(checkAnswer({ ...waiting, status: "busy" }, q, 0).notice.message).toContain("no longer waiting");
    expect(checkAnswer(waiting, q, 3).notice.message).toBe("No such choice");
    expect(checkAnswer(waiting, q, 0.5).notice.message).toBe("No such choice");
    expect(checkAnswer(waiting, q, 2)).toEqual({ ok: true, text: "",
      notice: { message: "→ demo: answering “3. No”…", severity: "info" } });
  });

  it("needs text for a row that takes it, and sends text only with such a row", () => {
    const q = parse(ASK);
    const empty = checkAnswer(waiting, q, 2, "  \x1b ");
    expect(empty.ok).toBe(false);
    expect(empty.notice.message).toContain("needs your text");
    expect(checkAnswer(waiting, q, 0, "ignored")).toMatchObject({ ok: true, text: "" });
    expect(checkAnswer(waiting, q, 2, "Purple")).toMatchObject({ ok: true, text: "Purple" });
  });

  it("refuses a Codex prompt its own parser didn't read, and a choice it can't pick", () => {
    const codex: AnswerTarget = { ...waiting, agent: "codex" };
    const shared = parse(CODEX_APPROVAL);                       // read by Claude's parser: not answerable
    expect(answerable("codex", shared)).toBe(false);
    expect(checkAnswer(codex, { ...shared, note: "it asks for a form" }, 0).notice.message)
      .toBe("terminALL can't answer this Codex prompt (it asks for a form) — /focus opens its window");
    const read: Question = { ...shared, agent: "codex", rows: shared.rows.map((r, i) => ({ ...r, unavailable: i === 1 ? "it stops Codex asking again" : "" })) };
    expect(answerable("codex", read)).toBe(true);
    expect(checkAnswer(codex, read, 1).notice.message).toContain("can't be picked from terminALL: it stops Codex asking again");
    expect(checkAnswer(codex, read, 0).ok).toBe(true);
  });

  it("counts the arrows from the cursor on the screen at send time", () => {
    const seen = parse(PERMISSION);
    const confirmed = confirmAnswer("demo", "claude", seen, parse(MOVED), 0, "");
    expect(confirmed).toEqual({ ok: true, input: UP + UP + ENTER, picked: "1. Yes" });
  });

  it("sends nothing when the question on screen changed or went away", () => {
    const seen = parse(PERMISSION);
    const changed = confirmAnswer("demo", "claude", seen, parse(PERMISSION.replaceAll("hello.txt", "other.txt")), 0, "");
    expect(changed.ok).toBe(false);
    expect(changed.ok ? "" : changed.notice.message).toBe("demo: the question on screen changed — not answered. Check it and pick again.");
    expect(confirmAnswer("demo", "claude", seen, null, 0, "").ok).toBe(false);
  });

  it("pastes a row's text and records what was picked", () => {
    const seen = parse(ASK);
    expect(confirmAnswer("demo", "claude", seen, seen, 2, "Purple")).toEqual({ ok: true,
      input: DOWN + DOWN + PASTE_START + "Purple" + PASTE_END + ENTER, picked: "3. Type something. · “Purple”" });
  });

  it("reports what the answer did", () => {
    const seen = parse(PERMISSION);
    expect(answerResult("demo", seen, null, 2, "")).toEqual({ message: "↵ demo: answered “3. No”", severity: "info" });
    expect(answerResult("demo", seen, parse(MOVED), 2, "").message).toBe("demo: sent “3. No”, but the question is still on screen");
  });
});

describe("the window's view", () => {
  it("lists the rows with their details joined and the fingerprint to answer by", () => {
    const q = parse(PERMISSION);
    const view = questionView({ name: "demo", agent: "claude" }, q);
    expect(view.title).toBe("Claude is asking · demo");
    expect(view.rows.map((r) => r.title)).toEqual(["1. Yes", "2. Yes, and always allow access to", "3. No"]);
    expect(view.rows[1]).toEqual({ title: "2. Yes, and always allow access to", detail: "/tmp/project from this project",
      text: false, available: true, note: "" });
    expect(view.cursor).toBe(0);
    expect(view.fingerprint).toBe(fingerprint(q));
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });
});
