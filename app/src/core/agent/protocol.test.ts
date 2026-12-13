import { describe, expect, it } from "vitest";
import type { Json } from "../json";
import * as protocol from "./protocol";

function report(status = "done", summary = "All done", extra: Json = {}): string {
  const body = { status, summary, changes: [], checks: [], questions: [], ...extra };
  return `Here is what I did.\n\n${protocol.REPORT_OPEN}${JSON.stringify(body)}${protocol.REPORT_CLOSE}`;
}

function decision(action: string, task: Json = {}, question = "", summary = "", criteria: Json[] = []): Json {
  const blank = { project: "", agent: "any", goal: "", changes: [], constraints: [], acceptance: [] };
  return { action, assessment: "", criteria, task: { ...blank, ...task }, question, summary };
}

const send = (project = "terminall", agent = "claude", goal = "Add a command palette"): Json =>
  decision("send", { project, agent, goal, changes: ["Open it with ⌘K"], acceptance: ["Tests pass"] });

describe("reports", () => {
  it("reads the last block of an answer, even inside a code fence", () => {
    const echoed = `Your task said: end with ${protocol.REPORT_OPEN}{...}${protocol.REPORT_CLOSE}. `;
    const r = protocol.parseReport(echoed + report("partial", "Half of it", { changes: ["a.py"], checks: ["pytest: 3 passed"] }));
    expect([r.status, r.summary, r.changes, r.checks, r.found]).toEqual(["partial", "Half of it", ["a.py"], ["pytest: 3 passed"], true]);
    const fenced = `${protocol.REPORT_OPEN}\n\`\`\`json\n${JSON.stringify({ status: "done", summary: "ok" })}\n\`\`\`\n${protocol.REPORT_CLOSE}`;
    expect(protocol.parseReport(fenced).status).toBe("done");
  });

  it("says a text too long for the log was cut", () => {
    const r = protocol.parseReport(report("done", "word ".repeat(400), { changes: ["x".repeat(1500)] }));
    expect([...r.summary].length).toBe(protocol.MAX_FIELD);
    expect(r.summary.endsWith("…")).toBe(true);
    expect([...r.changes[0]].length).toBe(protocol.MAX_FIELD);
    expect(r.changes[0].endsWith("…")).toBe(true);
    expect(protocol.parseReport(report("done", "Short")).summary).toBe("Short");      // nothing added when it fits
  });

  it.each([
    "I did it, all good.",
    `${protocol.REPORT_OPEN}not json${protocol.REPORT_CLOSE}`,
    `${protocol.REPORT_OPEN}${JSON.stringify({ status: "great" })}${protocol.REPORT_CLOSE}`,
    `${protocol.REPORT_OPEN}[1]${protocol.REPORT_CLOSE}`,
  ])("never takes an answer without a readable report for done: %s", (answer) => {
    const r = protocol.parseReport(answer);
    expect(r.status).toBe(protocol.UNKNOWN);
    expect(r.problem).toBeTruthy();
    expect(r.summary).toBeTruthy();                   // the supervisor still sees what the worker said
  });
});

describe("decisions", () => {
  it("checks a decision against the agent's limits", () => {
    const ok = protocol.validateDecision(send("Terminall", "any"), ["terminall"], ["claude"]);
    expect(ok.why).toBe("");
    expect([ok.ok?.task?.project, ok.ok?.task?.agent]).toEqual(["terminall", "claude"]);
    expect(protocol.validateDecision(send("secrets"), ["terminall"], ["claude"]).why)
      .toMatch(/^The supervisor asked to send a task to “secrets”/);
    expect(protocol.validateDecision(send("terminall", "codex"), ["terminall"], ["claude"]).why).toContain("may not use");
    expect(protocol.validateDecision(send("terminall", "claude", " "), ["terminall"], ["claude"]).why).toContain("without a goal");
    const unmet = decision("done", {}, "", "", [{ criterion: "Tests pass", met: false, evidence: "" }]);
    expect(protocol.validateDecision(unmet, ["terminall"], ["claude"]).why).toContain("aren't met");
    expect(protocol.validateDecision(decision("ask"), ["terminall"], ["claude"]).why).toContain("no question");
    expect(protocol.validateDecision({ action: "rm -rf" }, ["terminall"], ["claude"]).why).toContain("no known action");
    expect(protocol.validateDecision("text", ["terminall"], ["claude"]).why).toContain("isn't a JSON object");
  });

  it("needs every one of the agent's own criteria met for done", () => {
    const required = ["The palette opens with ⌘K", "Tests pass"];
    const one = decision("done", {}, "", "", [{ criterion: "Tests pass", met: true, evidence: "3 passed" }]);
    const d = protocol.validateDecision(one, ["terminall"], ["claude"], required);
    expect(d.ok).toBeNull();
    expect(d.why).toContain("“The palette opens with ⌘K”");
    expect(protocol.validateDecision(decision("done"), ["terminall"], ["claude"], required).ok).toBeNull();
    const both = decision("done", {}, "", "", [{ criterion: "the palette opens with  ⌘K", met: true, evidence: "seen" },
      { criterion: "Tests pass", met: true, evidence: "3 passed" }]);
    expect(protocol.validateDecision(both, ["terminall"], ["claude"], required).why).toBe("");
  });

  const slots = { planner: "codex", "developer-1": "claude", "developer-2": "claude" };
  it.each([
    [{ slot: "designer" }, "isn't one of this agent's sub-agents"],
    [{ slot: "planner", agent: "claude" }, "planner is a codex sub-agent"],
    [{ slot: "", agent: "claude" }, "no slot"],
  ])("refuses a task for a wrong slot or worker: %j", (task, problem) => {
    const d = protocol.validateDecision(decision("send", { project: "terminall", goal: "Do it", ...task }),
      ["terminall"], ["claude", "codex"], [], slots);
    expect(d.ok).toBeNull();
    expect(d.why).toContain(problem);
  });

  it("lets the slot decide the worker, and leaves the slot out for an agent without sub-agents", () => {
    const d = protocol.validateDecision(decision("send", { project: "terminall", goal: "Plan it", slot: "planner" }),
      ["terminall"], ["claude", "codex"], [], slots);
    expect([d.ok?.task?.agent, d.ok?.task?.slot]).toEqual(["codex", "planner"]);
    const plain = protocol.validateDecision(decision("send", { project: "terminall", goal: "Do it", slot: "planner", agent: "any" }),
      ["terminall"], ["claude", "codex"]);
    expect([plain.ok?.task?.agent, plain.ok?.task?.slot]).toEqual(["", ""]);
  });

  it("refuses a step longer than one prompt can hold, and lets the largest that fits through", () => {
    const big = decision("send", { project: "terminall", agent: "claude", goal: "Build it", changes: Array(8).fill("x".repeat(600)) });
    const d = protocol.validateDecision(big, ["terminall"], ["claude"]);
    expect(d.ok).toBeNull();
    expect(d.why).toContain("more than the 4500 a step can hold");
    const full = { project: "terminall", slot: "developer-1", goal: "g".repeat(300), changes: Array(12).fill("c".repeat(345)),
      constraints: [], acceptance: [] };
    const ok = protocol.validateDecision(decision("send", full), ["terminall"], ["claude", "codex"], [], slots);
    expect(ok.why).toBe("");
    expect(protocol.taskSize(ok.ok!.task!)).toBeLessThanOrEqual(protocol.MAX_TASK);
    expect(Object.keys(protocol.DECISION_SCHEMA.properties.task.properties)).not.toContain("attach_plan");
    expect(protocol.SUPERVISOR_SYSTEM).not.toContain("attach_plan");
  });
});

describe("envelopes and the supervisor's input", () => {
  it("puts every message in one format", () => {
    const e = protocol.envelope(protocol.NOTE, protocol.YOU, protocol.SUPERVISOR, 2, { text: "hi" }, 5.0);
    expect(e).toEqual({ protocol: "terminall-agents/1", type: "note", from: "you", to: "supervisor", round: 2, at: 5.0,
      body: { text: "hi" } });
    expect(protocol.isEnvelope(e)).toBe(true);
    expect(protocol.isEnvelope({ ...e, protocol: "other/1" })).toBe(false);
    expect(protocol.isEnvelope({ ...e, round: "2" })).toBe(false);
    expect(protocol.REPORT_INSTRUCTION).not.toContain("\n");      // typed into a session: one line
  });

  it("keeps the newest messages that fit, and the plan apart", () => {
    const messages = Array.from({ length: 10 }, (_, i) => ({ n: i, text: "x".repeat(100) }));
    const input = JSON.parse(protocol.supervisorInput({ name: "Palette" }, messages, 400, "The plan"));
    expect(input.messages.map((m: Json) => m.n)).toEqual([7, 8, 9]);
    expect([input.left_out, input.plan, input.protocol]).toEqual([7, "The plan", protocol.PROTOCOL]);
    expect(JSON.parse(protocol.supervisorInput({}, [{ big: "y".repeat(1000) }], 10)).messages).toHaveLength(1);   // the newest always
  });
});

describe("an agent described in your own words", () => {
  it("fills in the form, leaving out projects that aren't open", () => {
    const { fields, questions } = protocol.validateAgentDraft({
      name: "Faster export", role: "", goal: "Make mobile-app's export faster", criteria: ["Export takes under 1s"],
      constraints: [], projects: ["Mobile-app", "nowhere"], agents: ["codex", "gpt"], rounds: 99, questions: ["Which format?"],
    }, ["mobile-app", "terminall"]);
    expect(fields).toEqual({ name: "Faster export", role: "", goal: "Make mobile-app's export faster",
      criteria: ["Export takes under 1s"], constraints: [], projects: ["mobile-app"], agents: ["codex"], rounds: 6 });
    expect(questions).toEqual(["Which format?", "“nowhere” isn't an open project — open a session there, or choose another."]);
  });

  it("says why a description can't be filled in", () => {
    expect(protocol.validateAgentDraft([], []).questions).toEqual(["The answer wasn't the expected form."]);
    const { fields, questions } = protocol.validateAgentDraft({ goal: " " }, []);
    expect(fields).toBeNull();
    expect(questions[0]).toContain("didn't give the agent a goal");
    expect(protocol.validateAgentDraft({ goal: "g", agents: [] }, []).fields?.agents).toEqual(["claude", "codex"]);
  });
});
