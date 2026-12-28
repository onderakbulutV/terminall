import { describe, expect, it } from "vitest";
import { activityFor, autoGoesOn, dockMode, heldLine, keptLine, laneRequests, lanesLine, navRow, needsYou, pickSelected, slotsLine, statusLabel,
  stepOf, waitingCount } from "./agentState";
import { makeAgent, makeCard, makeLane, makeTarget } from "./agentTesting";

describe("how an agent stands", () => {
  it("needs you when one of its steps side by side asks something auto mode left for you", () => {
    const asks = [makeCard({ id: "c1", state: "waiting for your answer", running: true })];
    const agent = (held: { id: string; why: string }[], over = {}) => makeAgent({ auto: true, state: "step under way", card: "",
      lanes: { round: 1, joining: "", lanes: [makeLane({ held }), makeLane({ id: "ui", card: "c2" })] }, ...over });
    const left = [{ id: "a1", why: "it pushes" }];
    expect([needsYou(agent([]), asks), needsYou(agent(left), asks), needsYou(agent(left), []), needsYou(agent(left, { paused: true }), asks)])
      .toEqual([false, true, false, false]);
    expect([needsYou(agent([], { auto: false }), asks), navRow(agent(left), asks).label, navRow(agent([]), asks).label]).toEqual([true, "Asks you", "Working"]);
  });

  it("asks one step's request at a time, and a new one waits behind the one you are reading", () => {
    const ask = (id: string) => ({ id, kind: "command", title: "run a command", detail: id });
    const cards = [makeCard({ id: "c1", state: "waiting for your answer", running: true, approvals: [ask("late"), ask("fine")] }),
      makeCard({ id: "c2", state: "waiting for your answer", running: true, approvals: [ask("first")] })];
    const agent = makeAgent({ auto: true, state: "step under way", card: "", lanes: { round: 1, joining: "", lanes: [
      makeLane({ held: [{ id: "late", why: "it pushes" }] }), makeLane({ id: "ui", label: "Ui", card: "c2", held: [{ id: "first", why: "it deletes" }] })] } });
    const keys = (before: string[], a = agent) => laneRequests(a, cards, before).map((r) => r.key);
    expect(keys(["c2:first"])).toEqual(["c2:first", "c1:late"]);              // not the one auto mode is about to allow
    expect(keys([])).toEqual(["c1:late", "c2:first"]);
    expect(laneRequests(agent, cards, ["c2:first"])[0]).toMatchObject({ card: "c2", label: "Ui", why: "it deletes", approval: { detail: "first" } });
    expect(keys([], { ...agent, auto: false })).toEqual(["c1:late", "c1:fine", "c2:first"]);
  });

  it("says in one line how many steps side by side work, then what is done with their work", () => {
    const line = (...states: ("starting" | "working" | "joined" | "ready" | "stopped")[]) => lanesLine(makeAgent({ lanes: { round: 1, joining: states.every((s) => s === "ready") ? "Putting it together…" : "",
      lanes: states.map((state) => makeLane({ state })) } }));
    expect([line("starting", "starting"), line("working", "working"), line("stopped", "working"), line("ready", "ready"), line("stopped", "joined"), lanesLine(makeAgent())])
      .toEqual(["Getting the steps ready…", "2 steps working", "1 step working", "Putting it together…", "", ""]);
  });

  it("says on one line where a removed agent's uncommitted work stays", () => {
    expect([keptLine(), keptLine(["terminall/a1-r1-api"]), keptLine(["terminall/a", "terminall/b"]), keptLine(["terminall/a", "b", "c"])]).toEqual(["",
      "Uncommitted work stays on terminall/a1-r1-api", "Uncommitted work stays on terminall/a and 1 more branch",
      "Uncommitted work stays on terminall/a and 2 more branches"]);
  });

  it("counts the agents that need you", () => {
    expect(waitingCount([makeAgent({ state: "needs you" }), makeAgent({ state: "waiting for you to approve the step" }),
      makeAgent({ state: "needs you", paused: true }), makeAgent({ state: "done" })], [])).toBe(2);
    expect(slotsLine([{ label: "Planner", worker: "codex", session: "docs-site" },
      { label: "Developer 1", worker: "claude", session: "" }, { label: "Developer 2", worker: "", session: "" }]))
      .toBe("Planner (Codex): docs-site · Developer 1 (Claude Code): in the background · Developer 2: not used yet");
  });

  it("reads an agent's state as a short label and a tone", () => {
    expect(statusLabel(makeAgent({ state: "waiting for you to approve the step" }))).toEqual({ label: "Waiting for you", tone: "attention" });
    const waits = makeAgent({ state: "waiting for a plan to start over", card: "c1", auto: true });
    expect([statusLabel(waits), needsYou(waits, [makeCard()])]).toEqual([{ label: "Waiting", tone: "idle" }, false]);
    expect(statusLabel(makeAgent({ state: "step under way", paused: true }))).toEqual({ label: "Paused", tone: "idle" });
    expect(statusLabel(makeAgent({ state: "done", paused: true, over: true }))).toEqual({ label: "Done", tone: "ok" });
    expect(statusLabel(makeAgent({ state: "planning the next step", thinking: true }))).toEqual({ label: "Thinking", tone: "active" });
  });

  it("needs you for a step, a question, or its background run asking; the list says which", () => {
    const cards = [makeCard({ id: "c1", state: "waiting for your answer" }), makeCard({ id: "c2", state: "running in the background" })];
    const asking = makeAgent({ id: "a1", name: "Retry", state: "step under way", card: "c1", note: "Round 2: waiting" });
    const working = makeAgent({ id: "a2", name: "Docs", state: "step under way", card: "c2", goal: "Write docs" });
    const approve = makeAgent({ id: "a3", name: "Palette", state: "waiting for you to approve the step", card: "c3" });
    expect(needsYou(asking, cards)).toBe(true);
    expect(needsYou(working, cards)).toBe(false);
    expect(needsYou({ ...approve, paused: true }, cards)).toBe(false);
    expect(waitingCount([asking, working, approve], cards)).toBe(2);
    expect(navRow(asking, cards)).toEqual({ name: "Retry", tone: "attention", label: "Asks you", need: true, line: "Round 2: waiting" });
    expect(navRow(working, cards)).toEqual({ name: "Docs", tone: "active", label: "Working", need: false, line: "Write docs" });
    expect(navRow(approve, cards).label).toBe("To approve");
  });

  it("counts a blocked step as waiting for you, in the list too", () => {
    const cards = [makeCard({ id: "c1", state: "blocked" })];
    const a = makeAgent({ id: "a1", name: "Retry", state: "step under way", card: "c1", note: "Blocked" });
    expect(stepOf(a, cards)?.id).toBe("c1");
    expect(needsYou(a, cards)).toBe(true);
    expect(navRow(a, cards).label).toBe("Check the step");
    expect(stepOf(makeAgent({ card: "" }), cards)).toBeNull();
  });

  it("keeps what you chose while it exists, and never moves on a refresh", () => {
    const a = makeAgent({ id: "a1", state: "step under way" }), b = makeAgent({ id: "a2", state: "needs you" });
    expect(pickSelected(null, [], [])).toBe("new");
    expect(pickSelected(null, [a, b], [])).toBe("a2");
    expect(pickSelected("a1", [a, b], [])).toBe("a1");
    expect(pickSelected("types", [a], [])).toBe("types");
    expect(pickSelected("new", [a], [])).toBe("new");
    expect(pickSelected("gone", [a], [])).toBe("a1");
    expect(pickSelected("a9", [a], [], "a9")).toBe("a9");
  });
});

describe("the dock", () => {
  it("keeps a step only while it waits for you; once approved it is one line until its answer is read", () => {
    for (const state of ["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", "waiting for your answer"]) {
      expect(dockMode(makeCard({ state })), state).toBe("decide");
    }
    for (const state of ["sending", "staged", "submitted", "running in the background", "delivered"]) {
      expect(dockMode(makeCard({ state })), state).toBe("working");
    }
    expect(dockMode(null)).toBe("");
    expect(dockMode(makeCard({ state: "delivered", retry: true }))).toBe("decide");
  });

  it("says who has a step under way and what it does", () => {
    const bg = makeCard({ state: "running in the background", background: true,
      target: makeTarget({ provider: "Codex", label: "Codex · in the background (no window)" }),
      progress: { status: "running in the background", doing: "Read README.md", replies: 0, last: "" } });
    expect(activityFor(bg, "Planner")).toEqual({ text: "Planner · Codex in the background is working on it", doing: "Read README.md", tone: "" });
    const session = makeCard({ state: "delivered", target: makeTarget({ label: "Claude · mobile-app (ttys003)" }),
      progress: { status: "idle", doing: "", replies: 1, last: "" } });
    expect(activityFor(session).text).toBe("Claude · mobile-app (ttys003) has answered. The agent is reading it.");
    expect(activityFor({ ...session, progress: { status: "working", doing: "Edit app.ts", replies: 0, last: "" } }).doing).toBe("Edit app.ts");
    expect(activityFor({ ...session, state: "sending" }).text).toBe("Sending the step to Claude · mobile-app (ttys003)…");
    expect(activityFor({ ...bg, stopping: true }).text).toBe("Stopping Codex in the background…");
    expect(activityFor(makeCard({ state: "sending" })).text).toBe("Sending the step to its session…");
    const asks = activityFor({ ...session, progress: { status: "input?", doing: "", replies: 0, last: "" } });
    expect(asks.tone).toBe("ask");
    expect(asks.text).toMatch(/asking something in its window/);
    expect(activityFor({ ...session, progress: { status: "closed", doing: "", replies: 0, last: "" } }).text).toMatch(/has closed/);
  });

  it("in auto mode, treats a step to approve or a run's request as the agent's, not yours", () => {
    const goingOn = makeAgent({ mode: "auto", auto: true, state: "step under way", card: "c1" });
    expect(autoGoesOn(goingOn)).toBe(true);
    expect(autoGoesOn({ ...goingOn, paused: true })).toBe(false);
    expect(autoGoesOn({ ...goingOn, state: "waiting for you to approve the step" })).toBe(false);
    expect(autoGoesOn({ ...goingOn, mode: "ask", auto: false })).toBe(false);
    expect(dockMode(makeCard({ state: "awaiting approval" }), true)).toBe("working");
    expect(dockMode(makeCard({ state: "waiting for your answer", running: true }), true)).toBe("working");
    expect(dockMode(makeCard({ state: "blocked" }), true)).toBe("decide");
    const asking = [makeCard({ id: "c1", state: "waiting for your answer", running: true })];
    expect(needsYou(goingOn, asking)).toBe(false);
    expect(needsYou({ ...goingOn, mode: "ask", auto: false }, asking)).toBe(true);
    const bg = { background: true, target: makeTarget({ provider: "Codex" }) };
    expect(activityFor(makeCard({ ...bg, state: "awaiting approval" })).text).toBe("Auto mode is approving the step for Codex in the background…");
    expect(activityFor(makeCard({ ...bg, state: "waiting for your answer" })).text).toBe("Auto mode is allowing what Codex in the background asks…");
  });

  it("stops auto mode at a request the safety check left for you, and says why", () => {
    const a = makeAgent({ mode: "auto", state: "step under way", card: "c1", held: [{ id: "r1", why: "it pushes to a remote" }] });
    const cards = [makeCard({ id: "c1", state: "waiting for your answer", running: true })];
    expect(autoGoesOn(a)).toBe(false);
    expect(needsYou(a, cards)).toBe(true);
    expect(heldLine(a)).toBe("Auto mode didn't allow this because it pushes to a remote. Allow or deny it yourself.");
    expect(heldLine(makeAgent({ held: [] }))).toBe("");
  });
});
