import { describe, expect, it } from "vitest";
import { bubbleFor, newMessages, roundBreak, talkItems, unseenOf } from "./agentTalk";
import { makeMessage } from "./agentTesting";

const note = (text: string) => bubbleFor(makeMessage({ type: "note", from: "terminall", body: { text } }), "R");
const decision = (action: string, extra: Record<string, unknown> = {}) =>
  bubbleFor(makeMessage({ type: "decision", body: { action, assessment: "x", ...extra } }), "R");

describe("an agent's conversation", () => {
  it("reads messages as a conversation, and only new ones are added", () => {
    const brief = makeMessage({ key: "1", type: "brief", from: "supervisor", round: 1,
      body: { slot: "planner", worker: "Codex · acme", goal: "Write a plan", changes: ["List files"], acceptance: [] } });
    const labels = { planner: "Planner", "developer-1": "Developer 1" };
    expect(bubbleFor(brief, "Retry", labels)).toEqual({ side: "agent", who: "Retry", tone: "", title: "To Planner · Codex · acme: Write a plan",
      lines: ["List files"], detail: false });
    expect(bubbleFor(brief, "Retry").title).toBe("To Codex · acme: Write a plan");
    const rep = makeMessage({ key: "2", type: "report", from: "worker", round: 1,
      body: { slot: "developer-1", worker: "docs-site-7", status: "done", summary: "Built", changes: ["a.py"], checks: ["pytest ok"], questions: [] } });
    expect(bubbleFor(rep, "Retry", labels)).toEqual({ side: "worker", who: "Developer 1 · docs-site-7", tone: "good", title: "Done: Built",
      lines: ["Changed: a.py", "Checked: pytest ok"], detail: false });
    expect(bubbleFor(makeMessage({ type: "report", body: { status: "unknown", summary: "", problem: "No block." } }), "R").title)
      .toBe("No readable report: No block.");
    expect(decision("ask", { question: "Which branch?" }).title).toBe("Question for you: Which branch?");
    expect(bubbleFor(makeMessage({ type: "note", from: "you", body: { text: "Go" } }), "R").side).toBe("you");
    expect(note("Your last answer was refused: x").tone).toBe("warn");
    expect(newMessages([brief, rep], new Set(["1"])).map((m) => m.key)).toEqual(["2"]);
  });

  it("keeps routine messages behind All messages; questions, ends and problems never wait", () => {
    expect([decision("send").detail, decision("ask", { question: "?" }).detail, decision("done").detail, decision("fail").detail])
      .toEqual([true, false, false, false]);
    expect(note("Agent created. Plan the first step.").detail).toBe(true);
    expect(note("Your last answer was refused: x").detail).toBe(false);
    expect(note("Round 2's task didn't get an answer (it was blocked).").detail).toBe(false);
    expect(note("Round 1's task was not sent. Write the next step again, taking the developer's reply into account.").detail).toBe(true);
    expect(bubbleFor(makeMessage({ type: "report", body: { status: "unknown", problem: "No block." } }), "R").detail).toBe(false);
  });

  it("always shows what auto mode allowed and when it was switched, and warns about what it left for you", () => {
    expect([note("Auto mode allowed: run npm test.").detail, note("Auto mode allowed: run npm test.").tone]).toEqual([false, "auto"]);
    expect(note("Auto mode on: the agent approves its steps itself.").detail).toBe(false);
    expect(note("Plan the next step.").detail).toBe(true);
    const held = note("Auto mode left this for you: run git push — it pushes to a remote.");
    expect([held.tone, held.detail]).toEqual(["warn", false]);
  });

  it("starts each round with a divider", () => {
    expect(roundBreak(undefined, { round: 1 })).toBe("Round 1");
    expect(roundBreak(1, { round: 1 })).toBe("");
    expect(roundBreak(1, { round: 2 })).toBe("Round 2");
    expect(roundBreak(undefined, { round: 0 })).toBe("");
    const items = talkItems([makeMessage({ key: "a", round: 0 }), makeMessage({ key: "b", round: 1 }), makeMessage({ key: "c", round: 1 }),
      makeMessage({ key: "d", round: 0 }), makeMessage({ key: "e", round: 2 })]);
    expect(items.map((i) => (i.kind === "round" ? i.label : i.key))).toEqual(["a", "Round 1", "b", "c", "d", "Round 2", "e"]);
  });

  it("counts only the messages you would see as new", () => {
    const routine = makeMessage({ key: "1", body: { text: "Plan the next step." } });
    const question = makeMessage({ key: "2", type: "decision", body: { action: "ask", question: "?" } });
    expect(unseenOf([routine, question], false)).toBe(1);
    expect(unseenOf([routine, question], true)).toBe(2);
  });
});
