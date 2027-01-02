import { describe, expect, it } from "vitest";
import type { AgentForm } from "@shared/agent";
import { describeSettlement, draftPayload, draftSummary, fieldFor, formProblem, freshDraft, mergeDescribed, nameFrom,
  projectIn, startPrivacy, withKind, workerChoices, type AgentDraft } from "./agentDraft";
import type { AgentKind } from "./agentKinds";
import { isWorker, workerName } from "./agentState";

const kind = (over: Partial<AgentKind>): AgentKind => ({ id: "custom", label: "Custom agent", about: "", prompt: "", slots: [],
  criteria: [], rounds: 6, oneProject: false, oneBranch: false, builtin: true, sessions: {}, maxPrompt: 6000, ...over });
const PM = kind({ id: "product-manager", label: "Ally", oneProject: true, oneBranch: true, rounds: 12,
  criteria: ["Plan agreed", "Tests pass"], prompt: "You plan",
  slots: [{ id: "planner", label: "Planner", worker: "codex", instructions: "", readOnly: true, keepsPlan: true, upTo: 1 }] });
const CUSTOM = kind({});

describe("a new agent's draft", () => {
  it("takes its name, branch and project from what you wrote", () => {
    expect(nameFrom("I want the mobile app to retry a 429 once. Done when…")).toBe("Mobile app retry 429");
    expect(nameFrom("In mobile-app, retry a request that got a 429 once, after its Retry-After time.")).toBe("Retry request 429 Retry-After");
    expect(nameFrom("")).toBe("");
    const projects = [{ name: "mobile-app", root: "/r/m" }, { name: "api", root: "/r/a" }, { name: "acme-api", root: "/r/aa" }];
    expect(projectIn("In mobile-app, add retries", projects)).toBe("/r/m");
    expect(projectIn("acme-api only", projects)).toBe("/r/aa");
    expect(projectIn("mobile-app and api", projects)).toBe("");
  });

  it("takes Grok from what the supervisor prepared, and still starts with Claude Code and Codex", () => {
    expect(freshDraft(CUSTOM).agents).toEqual(["claude", "codex"]);
    const form: AgentForm = { name: "Review", role: "", goal: "Review it", criteria: ["c"], constraints: [], projects: [],
      agents: ["grok", "gpt", "codex"], rounds: 6 };
    expect(mergeDescribed(freshDraft(CUSTOM), CUSTOM, form).agents).toEqual(["grok", "codex"]);
    expect([workerName("grok"), workerName("codex"), workerName("gpt")]).toEqual(["Grok", "Codex", "gpt"]);
    expect([isWorker("grok"), isWorker("toString"), isWorker(1)]).toEqual([true, false, false]);
  });

  it("offers Grok as a worker where its CLI is installed, and lets an agent start with Grok alone", () => {
    const names = (choices: [string, string][]) => choices.map(([, label]) => label);
    expect(names(workerChoices({}, ["claude", "codex"]))).toEqual(["Claude Code", "Codex"]);        // not known yet
    expect(names(workerChoices({ grok: { status: "unavailable" } }, ["claude"]))).toEqual(["Claude Code", "Codex"]);
    for (const status of ["ready", "stale", "default-only"] as const) {
      expect(names(workerChoices({ grok: { status } }, []))).toEqual(["Claude Code", "Codex", "Grok"]);
    }
    expect(names(workerChoices({ grok: { status: "unavailable" } }, ["grok"]))).toEqual(["Claude Code", "Codex", "Grok"]);   // can be taken off
    const p = { name: "N", goal: "G", criteria: ["c"], projects: ["/a"], agents: ["grok" as const], rounds: 6 };
    expect(formProblem(p, CUSTOM)).toBe("");
    expect(draftPayload({ ...freshDraft(CUSTOM), text: "Review it", agents: ["grok"] }, CUSTOM).agents).toEqual(["grok"]);
    expect(draftSummary({ ...freshDraft(CUSTOM), text: "Review it", agents: ["grok", "codex"] }, CUSTOM, [])).toContain("Grok or Codex");
  });

  it("adds what the supervisor prepared, never over what you set", () => {
    const draft: AgentDraft = { ...freshDraft(PM), text: "Add ⌘K", name: "Mine", nameTouched: true, project: "/r/m", projectTouched: true,
      agents: ["claude", "codex"], rounds: "12" };
    const form: AgentForm = { name: "Palette", role: "", goal: "Ship a palette", criteria: ["tests pass", "⌘K opens it"],
      constraints: ["Don't push"], projects: ["/r/other"], agents: ["codex"], rounds: 6 };
    const pm = mergeDescribed(draft, PM, form);
    expect([pm.name, pm.project, pm.agents]).toEqual(["Mine", "/r/m", ["claude", "codex"]]);
    expect(pm.criteria).toEqual(["Plan agreed", "Tests pass", "⌘K opens it"]);
    expect(pm.constraints).toEqual(["Don't push"]);
    const c = mergeDescribed({ ...draft, nameTouched: false, projectTouched: false }, CUSTOM, form);
    expect([c.name, c.goal, c.project, c.agents, c.criteria]).toEqual(["Palette", "Ship a palette", "/r/other", ["codex"], ["tests pass", "⌘K opens it"]]);
    const p = draftPayload({ ...pm, mode: "auto" }, PM);
    expect([p.goal, p.mode, p.agents, p.projects, p.kind]).toEqual(["Add ⌘K", "auto", [], ["/r/m"], "product-manager"]);
    expect([p.name, p.autoName]).toEqual(["Mine", false]);
    expect(draftPayload({ ...draft, name: " " }, CUSTOM)).toMatchObject({ name: "Add K", autoName: true });   // until it names itself
    expect(draftPayload({ ...draft, name: "", text: "Can you…" }, CUSTOM)).toMatchObject({ name: "New agent", autoName: true });
    expect(draftPayload(draft, CUSTOM).mode).toBe("ask");
  });

  it("says what it still needs before it can start, and where", () => {
    const p = { name: "N", goal: "G", criteria: ["c"], projects: ["/a"], agents: [], rounds: 12 };
    expect(formProblem(p, PM)).toBe("");
    expect(formProblem(p, CUSTOM)).toBe("Choose at least one worker.");
    expect(formProblem({ ...p, projects: ["/a", "/b"] }, PM)).toBe("Choose only one project: this agent works in one.");
    expect(formProblem({ ...p, goal: "" }, PM)).toBe("Write what you want done.");
    expect(formProblem({ ...p, criteria: [] }, PM)).toBe("Say when it is done: add at least one check.");
    expect(formProblem({ ...p, projects: [] }, PM)).toBe("Choose the project it works in.");
    expect(formProblem({ ...p, rounds: 31 }, PM)).toBe("Steps go from 1 to 30.");
    const ok = { name: "n", goal: "g", criteria: ["c"], projects: ["/a"], agents: ["claude" as const], rounds: 3 };
    expect(fieldFor(formProblem({ ...ok, name: "" }, CUSTOM))).toBe("name");
    expect(fieldFor(formProblem({ ...ok, goal: "" }, CUSTOM))).toBe("text");
    expect(fieldFor(formProblem({ ...ok, criteria: [] }, CUSTOM))).toBe("checks");
    expect(fieldFor(formProblem({ ...ok, projects: [] }, CUSTOM))).toBe("project");
    expect(fieldFor(formProblem({ ...ok, agents: [] }, CUSTOM))).toBe("workers");
  });

  it("takes a description's result only under its own id, once it is done", () => {
    const done = { done: true, ok: true, form: null, questions: [], error: "" };
    const described = { a1: done, b2: { ...done, done: false } };
    expect(describeSettlement({ id: null }, described)).toBeNull();
    expect(describeSettlement({ id: "b2" }, described)).toBeNull();
    expect(describeSettlement({ id: "c3" }, described)).toBeNull();
    expect(describeSettlement({ id: "a1" }, described)).toBe(done);
  });

  it("follows a new type in what you didn't set, and sums itself up next to Start", () => {
    const d = { ...freshDraft(CUSTOM), criteria: ["Mine"], criteriaTouched: true };
    const moved = withKind(d, PM);
    expect([moved.kind, moved.criteria, moved.instructions, moved.rounds]).toEqual(["product-manager", ["Mine"], "You plan", "12"]);
    const projects = [{ root: "/r/m", name: "mobile-app", label: "mobile-app — ~/r/m" }];
    expect(draftSummary({ ...moved, text: "In mobile-app, retry a 429 once.", project: "/r/m" }, PM, projects))
      .toBe("in mobile-app · Ally decides how it is done · up to 12 steps");
    const own = { ...PM, id: "type-1", label: "Reviewer" };
    expect(draftSummary({ ...moved, text: "Review it", project: "/r/m" }, own, projects)).toBe("in mobile-app · Planner · up to 12 steps · on its own branch");
    expect(draftSummary(moved, PM, projects)).toBe("");
    expect(startPrivacy("", "ask").warn).toBe(true);
    expect(startPrivacy("Claude Code", "auto").text).toMatch(/reads their answers with .*\. Auto mode:/);
  });
});
