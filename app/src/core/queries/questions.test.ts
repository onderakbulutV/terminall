import { describe, expect, it } from "vitest";
import { RAW_IDLE, RAW_WAITING } from "../claude/session";
import { DOWN, ENTER, PASTE_END, PASTE_START, UP } from "../questions/keys";
import { fingerprint } from "../questions/question";
import { ASK, CODEX_APPROVAL, PERMISSION } from "../questions/screens";
import { readQuestion, SessionQuestions } from "../questions/watch";
import { sessionQuestion } from "../dashboardView";
import { makeSession } from "../timeline/testing";
import { answerOutcome, askedQuestion, prepareAnswer, type PendingAnswers, type QuestionContext } from "./questions";

const MOVED = PERMISSION.replace(" ❯ 1. Yes", "   1. Yes").replace("   3. No", " ❯ 3. No");

/** A waiting session on ttys001, shown by the app's terminal "t1" with `screen`. */
function setup(screen: string | undefined, fields: Parameters<typeof makeSession>[0] = { sid: "s1", name: "demo" }) {
  const session = makeSession({ status: RAW_WAITING, ...fields });
  const screens: Record<string, string | undefined> = { ttys001: screen };
  const questions = new SessionQuestions();
  const pending: PendingAnswers = new Map();
  const ctx: QuestionContext = {
    sessions: [session], questions, pending,
    screenOf: (tty) => screens[tty],
    terminalOf: (tty) => (tty === "ttys001" ? "t1" : undefined),
  };
  questions.refresh(ctx.sessions, ctx.screenOf);
  const fp = () => fingerprint(questions.find(session)!);
  return { session, screens, questions, ctx, fp };
}

describe("the questions on screen", () => {
  it("reads the question of a waiting session, and none of a session that isn't waiting", () => {
    const { session, questions, ctx } = setup(PERMISSION);
    expect(questions.find(session)?.rows).toHaveLength(3);
    session.status = RAW_IDLE;
    expect(questions.find(session)).toBeNull();
    questions.refresh(ctx.sessions, ctx.screenOf);
    session.status = RAW_WAITING;
    expect(questions.find(session)).toBeNull();          // not kept once it stopped waiting
  });

  it("keeps the last question while the screen can't be read, and drops it once the screen shows none", () => {
    const { session, screens, questions, ctx } = setup(PERMISSION);
    screens.ttys001 = undefined;
    questions.refresh(ctx.sessions, ctx.screenOf);
    expect(questions.find(session)).not.toBeNull();
    screens.ttys001 = "$ ";
    questions.refresh(ctx.sessions, ctx.screenOf);
    expect(questions.find(session)).toBeNull();
  });

  it("puts what a waiting session asks in its details", () => {
    const { session, questions } = setup(PERMISSION);
    expect(sessionQuestion(session, questions)).toEqual({ prompt: "Do you want to proceed?", choices: 3, answerable: true });
    expect(sessionQuestion(undefined, questions)).toBeNull();
  });

  it("reads a Codex screen with Codex's parser", () => {
    const codex = makeSession({ sid: "codex:1", name: "cx", agent: "codex", status: RAW_WAITING });
    const q = readQuestion(codex, () => CODEX_APPROVAL);
    expect(q?.agent).toBe("codex");
    expect(q?.rows.some((r) => !r.unavailable)).toBe(true);
  });
});

describe("the question query", () => {
  it("shows the question with the fingerprint to answer by", () => {
    const { ctx, fp } = setup(PERMISSION);
    const asked = askedQuestion("s1", ctx);
    expect(asked.asking && asked.view.title).toBe("Claude is asking · demo");
    expect(asked.asking && asked.view.fingerprint).toBe(fp());
  });

  it("says why there is nothing to answer", () => {
    expect(askedQuestion("s1", setup("$ ").ctx)).toEqual({ asking: false,
      reason: "demo is waiting for an answer, but terminALL can't read its question here (only the terminals inside " +
        "terminALL can be read) — /focus opens its window" });
    const idle = setup(PERMISSION, { sid: "s1", name: "demo", status: RAW_IDLE });
    expect(askedQuestion("s1", idle.ctx)).toEqual({ asking: false, reason: "demo isn't asking anything right now" });
    expect(askedQuestion("nope", idle.ctx)).toEqual({ asking: false, reason: "This row isn't asking anything right now" });
  });
});

describe("answering", () => {
  it("returns the keys counted from where the cursor is on a fresh screen, for the session's terminal", () => {
    const { ctx, screens, fp } = setup(PERMISSION);
    const fingerprint = fp();
    screens.ttys001 = MOVED;                               // the cursor moved since the view was drawn
    expect(prepareAnswer({ sid: "s1", fingerprint, row: 0, text: "" }, ctx))
      .toEqual({ ok: true, terminal: "t1", input: UP + UP + ENTER, name: "demo" });
  });

  it("pastes the text of a row that takes it", () => {
    const { ctx, fp } = setup(ASK);
    const prepared = prepareAnswer({ sid: "s1", fingerprint: fp(), row: 2, text: "Purple\n" }, ctx);
    expect(prepared.ok && prepared.input).toBe(DOWN + DOWN + PASTE_START + "Purple" + PASTE_END + ENTER);
  });

  it("refuses an answer to another question, a changed screen, a missing choice or text", () => {
    const { ctx, screens, fp } = setup(ASK);
    const fingerprint = fp();
    const message = (row: number, text = "", fp = fingerprint) => {
      const p = prepareAnswer({ sid: "s1", fingerprint: fp, row, text }, ctx);
      return p.ok ? "" : p.outcome.message;
    };
    expect(message(0, "", "old")).toBe("The question on screen changed — not answered. Check it and pick again.");
    expect(message(9)).toBe("No such choice");
    expect(message(2)).toBe("“3. Type something.” needs your text — not answered");
    screens.ttys001 = PERMISSION;
    expect(message(0)).toBe("demo: the question on screen changed — not answered. Check it and pick again.");
    expect(ctx.pending.size).toBe(0);
  });

  it("refuses a second answer to the same question until the first one's result is read", () => {
    const { ctx, fp } = setup(PERMISSION);
    const request = { sid: "s1", fingerprint: fp(), row: 0, text: "" };
    expect(prepareAnswer(request, ctx).ok).toBe(true);
    const again = prepareAnswer({ ...request, row: 2 }, ctx);
    expect(again.ok ? "" : again.outcome.message).toBe("demo: an answer is already on its way — not sent again");
    answerOutcome(request, ctx);
    expect(prepareAnswer(request, ctx).ok).toBe(true);
  });

  it("refuses a session that runs outside the app's terminals", () => {
    const { ctx, fp } = setup(PERMISSION);
    const prepared = prepareAnswer({ sid: "s1", fingerprint: fp(), row: 0, text: "" }, { ...ctx, terminalOf: () => undefined });
    expect(prepared).toEqual({ ok: false, outcome: { ok: false, message: "demo closed or moved to another window — not answered",
      severity: "warning" } });
  });

  it("says what the answer did, from the screen after it", () => {
    const { ctx, screens, fp } = setup(PERMISSION);
    const request = { sid: "s1", fingerprint: fp(), row: 2, text: "" };
    expect(prepareAnswer(request, ctx).ok).toBe(true);
    expect(answerOutcome(request, ctx)).toEqual({ ok: true, message: "demo: sent “3. No”, but the question is still on screen",
      severity: "warning" });
    prepareAnswer(request, ctx);
    screens.ttys001 = "⏺ Done.";
    expect(answerOutcome(request, ctx)).toEqual({ ok: true, message: "↵ demo: answered “3. No”", severity: "information" });
    expect(ctx.pending.size).toBe(0);
  });

  it("notes each answer written in the live feed, with what was picked", () => {
    const { ctx, fp } = setup(PERMISSION);
    const noted: [string, string][] = [];
    const withFeed = { ...ctx, noteAnswer: (s: { name: string }, picked: string) => noted.push([s.name, picked]) };
    const request = { sid: "s1", fingerprint: fp(), row: 2, text: "" };
    answerOutcome(request, withFeed);                      // nothing was written: nothing to note
    expect(noted).toEqual([]);
    expect(prepareAnswer(request, withFeed).ok).toBe(true);
    answerOutcome(request, withFeed);
    expect(noted).toEqual([["demo", "3. No"]]);
  });
});
