import { describe, expect, it } from "vitest";
import { FakeRun } from "./runs/fake";
import { approval, finished, started } from "./runs/events";
import type { HelperTrees } from "./helperTrees";
import { helperProblem, Helpers, type HelperTask, type HelperView } from "./helpers";

const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(changed = false, minutes = 0) {
  const runs: FakeRun[] = [];
  const copies: string[] = [];
  const removed: string[] = [];
  const answers: [string, number, HelperView, string][] = [];
  const trees: HelperTrees = {
    make: async (_root, ref, name) => { copies.push(`${ref} ${name}`); return `/copies/${name}`; },
    changed: async () => changed,
    remove: async (_root, path) => { removed.push(path); },
    sweep: async () => {},
  };
  const usage: string[] = [];
  const helpers = new Helpers({
    create: (agent, root, onEvent) => { const r = new FakeRun(root, onEvent, agent); runs.push(r); return r; },
    trees, answered: (mid, round, h, answer) => answers.push([mid, round, h, answer]),
    usage: (r) => usage.push(`${r.provider} ${r.window} ${r.status}`), ...(minutes ? { minutes: () => minutes } : {}),
  });
  return { helpers, runs, copies, removed, answers, usage };
}

const task = (slot: string, worker: "claude" | "codex" = "codex"): HelperTask =>
  ({ slot, label: slot, worker, goal: `Review as ${slot}`, prompt: `Review the last commit as ${slot}.` });

describe("read-only helpers", () => {
  it("run each in its own copy, may only read, and pass their answers on", async () => {
    const t = setup();
    t.helpers.start("a1", 3, "/w/app", "feature/x", [task("reviewer"), task("explorer", "claude"), task("third")]);
    await settle();
    expect(t.copies).toEqual(["feature/x a1-r3-1", "feature/x a1-r3-2"]);        // two at most
    expect(t.runs.map((r) => [r.agent, r.root, r.readOnly, r.prompt])).toEqual([
      ["codex", "/copies/a1-r3-1", true, "Review the last commit as reviewer."],
      ["claude", "/copies/a1-r3-2", true, "Review the last commit as explorer."]]);
    expect(t.helpers.running("a1")).toBe(true);
    expect(t.helpers.view("a1").map((h) => h.state)).toEqual(["running", "running"]);
    t.runs[0].emit(started("codex-s1"));
    expect([...t.helpers.sessions()]).toEqual(["codex-s1"]);                       // not a session to tell you about
    t.runs[0].emit(approval("x1", "command", "run npm test", "npm test"));         // nothing it asks is allowed
    expect(t.runs[0].answers).toEqual([["x1", false]]);
    t.runs[0].emit(finished(true, "The retry has no test."));
    t.runs[1].emit(finished(true, "It lives in src/api/client.ts."));
    await t.helpers.settled("a1");
    expect(t.helpers.running("a1")).toBe(false);
    expect(t.answers.map(([mid, round, h, answer]) => [mid, round, h.slot, h.state, answer])).toEqual([
      ["a1", 3, "reviewer", "done", "The retry has no test."], ["a1", 3, "explorer", "done", "It lives in src/api/client.ts."]]);
    expect(t.removed).toEqual(["/copies/a1-r3-1", "/copies/a1-r3-2"]);
  });

  it("leaves out the answer of a helper that changed its copy, or ended without one", async () => {
    const t = setup(true);
    t.helpers.start("a1", 1, "/w/app", "", [task("reviewer")]);
    await settle();
    expect(t.copies).toEqual(["HEAD a1-r1-1"]);                                   // no branch yet: the project's commit
    t.runs[0].emit(finished(true, "Edited it anyway."));
    await t.helpers.settled("a1");
    expect(t.answers[0][2]).toMatchObject({ state: "failed", note: "It changed files in its read-only copy, so its answer is left out." });
    expect(t.answers[0][3]).toBe("");
    const u = setup();
    u.helpers.start("a1", 1, "/w/app", "", [task("reviewer")]);
    await settle();
    u.runs[0].emit(finished(false, "", "Codex stopped with an error."));
    await u.helpers.settled("a1");
    expect(u.answers[0][2]).toMatchObject({ state: "failed", note: "Codex stopped with an error." });
  });

  it("stop with their agent, and say nothing more", async () => {
    const t = setup();
    t.helpers.start("a1", 1, "/w/app", "", [task("reviewer")]);
    await settle();
    await t.helpers.stop("a1");
    expect(t.runs[0].stopped).toBe(true);
    expect(t.answers).toEqual([]);
    expect(t.removed).toEqual(["/copies/a1-r1-1"]);
    expect(t.helpers.view("a1")).toEqual([]);
  });

  it("are only read-only sub-agents that don't keep the plan and work elsewhere this round", () => {
    const sub = (over = {}) => ({ id: "reviewer", readOnly: true, keepsPlan: false, worker: "codex", ...over });
    expect(helperProblem(sub(), "developer", [])).toBe("");
    expect(helperProblem(null, "developer", [])).toContain("names no sub-agent");
    expect(helperProblem(sub({ readOnly: false }), "developer", [])).toContain("may change files");
    expect(helperProblem(sub({ keepsPlan: true }), "developer", [])).toContain("keeps the plan");
    expect(helperProblem(sub(), "reviewer", [])).toContain("already works in this round");
    expect(helperProblem(sub(), "developer", ["reviewer"])).toContain("already works in this round");
    expect(helperProblem(sub({ worker: "grok" }), "developer", [])).toContain("can't run read-only");
  });

  it("pass on what their runs say about the plan's usage, keep a time limit's reason, and all stop when terminALL closes", async () => {
    const t = setup(false, 0.0001);
    t.helpers.start("a1", 1, "/w/app", "", [task("reviewer")]);
    t.helpers.start("a2", 1, "/w/app", "", [task("reviewer")]);
    await settle();
    t.runs[0].emit({ type: "usage", provider: "codex", window: "5h", usedPercent: 91, resetsAt: 1, status: "warning" });
    expect(t.usage).toEqual(["codex 5h warning"]);
    await new Promise((r) => setTimeout(r, 30));                                  // past its (tiny) time limit
    await t.helpers.settled("a1");
    expect(t.answers.find(([mid]) => mid === "a1")![2].note).toMatch(/^It ran longer than/);
    await t.helpers.stopAll();
    expect(t.runs.every((r) => r.stopped)).toBe(true);
    expect([t.helpers.view("a1"), t.helpers.view("a2")]).toEqual([[], []]);
  });
});
