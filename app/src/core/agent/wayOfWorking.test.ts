import { describe, expect, it } from "vitest";
import type { Json } from "../json";
import { approveAndSend, Runs, testChat } from "./chatTesting";
import { CODE } from "./fixtures";
import { APPROVAL, DONE } from "./missions";
import { REPORT_CLOSE, REPORT_OPEN } from "./protocol";
import { finished, started } from "./runs";
import { Agents, type AgentsOptions } from "./supervisor";
import type { Supervisor } from "./supervisorSystem";
import { ALLY_INSTRUCTIONS, builtin, PRODUCT_MANAGER } from "./types";

const ROOT = `${CODE}/terminall`;
const CHECKS = builtin(PRODUCT_MANAGER)!.checks;
const step = (slot: string, goal: string): Json => ({ action: "send", assessment: "", criteria: [], question: "", summary: "", progress: "made",
  branch: "fix/readme-typo", task: { project: "terminall", agent: "claude", slot, goal, changes: [], constraints: [], acceptance: [] } });
const done: Json = { action: "done", assessment: "", criteria: CHECKS.map((criterion) => ({ criterion, met: true, evidence: "seen" })), question: "", summary: "All set.", task: {} };

/** An agent whose Ally gives these decisions; `round` runs its next step to the end of its report. */
async function work(decisions: Json[], mode = "auto", more: Partial<AgentsOptions> = {}) {
  const runs = new Runs(), t = testChat({ runner: runs.runner }), ran: string[] = [];
  const ally: Supervisor = { label: "Test", language: "English", instructions: "", ask: async () => decisions.shift()! };
  const agents = new Agents({ chat: t.chat, supervisor: async () => ally, paths: { home: "/Users/test", realpath: (p) => p },
    checks: { commands: () => ({ [ROOT]: "npm test" }), runner: { run: async (c) => { ran.push(c); return { code: 0, output: "", timedOut: false }; } } }, ...more });
  const { id } = await agents.create({ kind: PRODUCT_MANAGER, name: "Work", goal: "Do it", projects: [ROOT], mode, rounds: 12 }) as { id: string };
  const think = async () => { const { think: due, send } = agents.tick(); for (const [mid, token] of due) await agents.think(mid, token); return send; };
  const round = async () => {
    await think();
    const [card] = await think();
    if (card) await t.chat.send(card);
    const run = runs.made.at(-1)!;
    run.emit(started("s1"));
    run.emit(finished(true, `${REPORT_OPEN}${JSON.stringify({ status: "done", summary: "Did it", changes: [], checks: [], questions: [] })}${REPORT_CLOSE}`));
    await think();
  };
  return { t, agents, ran, think, round, m: agents.find(id)!, view: () => agents.view().find((a) => a.id === id)! };
}

describe("Ally's way of working", () => {
  it("plans everything but a small fix, and says what counts as one", () => {
    expect(ALLY_INSTRUCTIONS).toContain("Anything else is planned first");
    expect(ALLY_INSTRUCTIONS).toContain("When you aren't\n  sure that it is small, it isn't.");
  });

  it("shows no plan for a small fix, and still checks it", async () => {
    const w = await work([step("developer-1", "Fix the typo"), done]);
    await w.round();
    await w.think();
    expect([w.m.state, w.m.branch, w.ran]).toEqual([DONE, "fix/readme-typo", ["npm test"]]);
    expect([w.view().phases, w.view().phase]).toEqual([[], -1]);
  });

  it("shows where planned work stands", async () => {
    const w = await work([step("planner", "Plan it"), step("developer-1", "Build it"), done]);
    await w.round();
    expect(w.view().phases[w.view().phase]).toBe("Plan");
    await w.round();
    await w.think();
    expect(w.view().phases[w.view().phase]).toBe("Delivered");
  });

  it("has nothing to check or deliver for a question", async () => {
    const w = await work([step("researcher", "Where are the routes?"), done]);
    await w.round();
    await w.think();
    expect([w.m.state, w.m.note, w.m.branch, w.ran]).toEqual([DONE, "All set.", "", []]);
    const sent = w.t.chat.cards[0].constraints.join("\n");
    expect([sent.includes("Don't create or switch branches."), sent.includes("creating it")]).toEqual([true, false]);
  });

  it("asks before a step without a plan when you approve the plan, and again once there is one", async () => {
    const w = await work([step("developer-1", "Fix the typo")], "plan");
    await w.think();
    await w.think();
    expect([w.m.state, w.m.note.includes("It has no plan.")]).toEqual([APPROVAL, true]);
    await approveAndSend(w.t.chat, w.t.chat.find(w.m.card)!);
    w.agents.approvedByYou(w.t.chat.find(w.m.card)!);
    expect(w.m.autoNow()).toBe(true);
    w.m.planRound = 2;
    expect(w.m.planPending()).toBe(true);
  });
});
