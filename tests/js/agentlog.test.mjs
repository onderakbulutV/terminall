// Agents, without the page (src/terminall/desktop/web/agentlog.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { branchFor, bubbleFor, describeSettlement, draftPayload, fieldFor, formProblem, mergeDescribed, nameFrom, newMessages,
         projectIn, sessionsLine, statusLabel, slotsLine, splitCards, typeEditing, typePayload, typeView, waitingCount, needsYou, navRow, pickSelected,
         dockMode, activityFor, roundBreak, stepOf, autoGoesOn, heldLine } from "../../src/terminall/desktop/web/agentlog.js";

const PM = { id: "product-manager", label: "Product manager", oneProject: true, rounds: 12, slots: [{ id: "planner" }],
             criteria: ["Plan agreed", "Tests pass"] };
const CUSTOM = { id: "custom", label: "Custom agent", oneProject: false, rounds: 6, slots: [], criteria: [] };

test("a new agent's name, branch and project come from what you wrote", () => {
  assert.equal(nameFrom("I want the mobile app to retry a 429 once. Done when…"), "Mobile app retry 429");
  assert.equal(nameFrom("In mobile-app, retry a request that got a 429 once, after its Retry-After time."),
    "Retry request 429 Retry-After");
  assert.equal(nameFrom(""), "");
  assert.equal(branchFor("Mobile app retry 429"), "feature/mobile-app-retry-429");
  assert.equal(branchFor("!!"), "feature/feature");
  const projects = [{ name: "mobile-app", root: "/r/m" }, { name: "api", root: "/r/a" }, { name: "acme-api", root: "/r/aa" }];
  assert.equal(projectIn("In mobile-app, add retries", projects), "/r/m");
  assert.equal(projectIn("acme-api only", projects), "/r/aa");                 // "api" inside "acme-api" doesn't count
  assert.equal(projectIn("mobile-app and api", projects), "");                 // two: you choose
});

test("what the supervisor prepared is added to your draft, never over what you set", () => {
  const draft = { text: "Add ⌘K", name: "Mine", nameTouched: true, goal: "", criteria: ["Plan agreed", "Tests pass"],
                  constraints: [], project: "/r/m", projectTouched: true, agents: ["claude", "codex"], ask: true, rounds: 12,
                  instructions: "" };
  const form = { name: "Palette", goal: "Ship a palette", criteria: ["tests pass", "⌘K opens it"], constraints: ["Don't push"],
                 projects: ["/r/other"], agents: ["codex"], rounds: 6 };
  const pm = mergeDescribed(draft, PM, form);
  assert.deepEqual([pm.name, pm.project, pm.agents], ["Mine", "/r/m", ["claude", "codex"]]);
  assert.deepEqual(pm.criteria, ["Plan agreed", "Tests pass", "⌘K opens it"]);   // the kind's stay, no duplicate
  assert.deepEqual(pm.constraints, ["Don't push"]);
  const c = mergeDescribed({ ...draft, nameTouched: false, projectTouched: false }, CUSTOM, form);
  assert.deepEqual([c.name, c.goal, c.project, c.agents, c.criteria],
    ["Palette", "Ship a palette", "/r/other", ["codex"], ["tests pass", "⌘K opens it"]]);   // not chosen by you: taken
  const p = draftPayload({ ...pm, ask: false }, PM);
  assert.deepEqual([p.goal, p.mode, p.agents, p.projects, p.kind], ["Add ⌘K", "auto", [], ["/r/m"], "product-manager"]);
  assert.equal(draftPayload({ ...draft, name: " " }, CUSTOM).name, "Add K");   // an empty name: one from the text
  assert.equal(draftPayload(draft, CUSTOM).mode, "ask");                         // asking is the default
});

test("a new agent says what it still needs before it can start", () => {
  const p = { name: "N", goal: "G", criteria: ["c"], projects: ["/a"], agents: [], rounds: 12 };
  assert.equal(formProblem(p, PM), "");
  assert.equal(formProblem(p, CUSTOM), "Choose Claude Code, Codex or both.");
  assert.equal(formProblem({ ...p, projects: ["/a", "/b"] }, PM), "A product manager works in one project — choose only one.");
  assert.equal(formProblem({ ...p, goal: "" }, PM), "Write what you want done.");
  assert.equal(formProblem({ ...p, criteria: [] }, PM), "Add at least one check under Done when.");
  assert.equal(formProblem({ ...p, projects: [] }, PM), "Choose the project it works in.");
  assert.equal(formProblem({ ...p, rounds: 31 }, PM), "Steps go from 1 to 30.");
});

test("messages read as a conversation, and only new ones are added", () => {
  const brief = { key: "1", type: "brief", from: "supervisor", to: "worker", round: 1,
                  body: { slot: "planner", worker: "Codex · acme", goal: "Write a plan", changes: ["List files"], acceptance: [] } };
  const labels = { planner: "Planner", "developer-1": "Developer 1" };
  assert.deepEqual(bubbleFor(brief, "Retry", labels), { side: "agent", who: "Retry", tone: "", title: "To Planner · Codex · acme: Write a plan", lines: ["List files"], detail: false });
  assert.equal(bubbleFor(brief, "Retry").title, "To Codex · acme: Write a plan");     // a sub-agent it doesn't name
  const rep = { key: "2", type: "report", from: "worker", to: "supervisor", round: 1,
                body: { slot: "developer-1", worker: "terminall-7", status: "done", summary: "Built", changes: ["a.py"], checks: ["pytest ok"], questions: [] } };
  assert.deepEqual(bubbleFor(rep, "Retry", labels), { side: "worker", who: "Developer 1 · terminall-7", tone: "good", title: "Done: Built",
                                              lines: ["Changed: a.py", "Checked: pytest ok"], detail: false });
  assert.equal(bubbleFor({ type: "report", body: { status: "unknown", summary: "", problem: "No block." } }, "R").title,
    "No readable report: No block.");
  assert.equal(bubbleFor({ type: "decision", body: { action: "ask", question: "Which branch?" } }, "R").title, "Question for you: Which branch?");
  assert.equal(bubbleFor({ type: "note", from: "you", body: { text: "Go" } }, "R").side, "you");
  assert.equal(bubbleFor({ type: "note", from: "terminall", body: { text: "Your last answer was refused: x" } }, "R").tone, "warn");
  assert.deepEqual(newMessages([brief, rep], new Set(["1"])).map((m) => m.key), ["2"]);
});

test("a description's result is taken only under its own id, once it is done", () => {
  const described = { a1: { done: true, ok: true, form: { name: "X" } }, b2: { done: false } };
  assert.equal(describeSettlement({ id: null }, described), null);          // not handed over yet
  assert.equal(describeSettlement({ id: "b2" }, described), null);          // still being prepared
  assert.equal(describeSettlement({ id: "c3" }, described), null);          // another description's result isn't it
  assert.equal(describeSettlement({ id: "a1" }, described).form.name, "X");
});

test("an agent's steps stay out of the chat, and the tab counts the agents that need you", () => {
  const s = splitCards([{ id: "1" }, { id: "2", owner: "agent-1" }, { id: "3", owner: "" }]);
  assert.deepEqual([s.chat.map((c) => c.id), s.steps.map((c) => c.id)], [["1", "3"], ["2"]]);
  assert.equal(waitingCount([{ state: "needs you" }, { state: "waiting for you to approve the step" },
                             { state: "needs you", paused: true }, { state: "done" }]), 2);
  assert.equal(slotsLine([{ label: "Planner", worker: "codex", session: "terminall" },
                          { label: "Developer 1", worker: "claude", session: "" }]),
    "Planner (Codex): terminall · Developer 1 (Claude Code): not used yet");
});

test("an agent type is shown, copied and saved in the shape Python keeps it", () => {
  const py = { id: "product-manager", name: "Product manager", description: "Plans", instructions: "You are…",
               sub_agents: [{ id: "planner", label: "Planner", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true },
                            { id: "developer-1", label: "Developer 1", worker: "claude", instructions: "", read_only: false, keeps_plan: false }],
               checks: ["Plan agreed"], max_steps: 12, one_project: true, one_branch: true, builtin: true, sessions: { codex: 1, claude: 1 } };
  const t = typeView(py);
  assert.deepEqual([t.label, t.rounds, t.slots[0].keepsPlan, t.builtin], ["Product manager", 12, true, true]);
  assert.equal(sessionsLine({ codex: 1, claude: 2 }), "1 Codex and 2 Claude Code sessions");
  assert.equal(sessionsLine({ claude: 1 }), "1 Claude Code session");
  assert.equal(sessionsLine({}), "");
  const copy = typeEditing(t, true);
  assert.deepEqual([copy.id, copy.name], ["", "Product manager (copy)"]);
  copy.subs[0].label = "Architect";                       // the copy's sub-agents are its own
  assert.equal(t.slots[0].label, "Planner");
  const back = typePayload({ ...copy, checks: ["Plan agreed", " "], steps: "9" });
  assert.deepEqual([back.id, back.max_steps, back.checks, back.sub_agents[0]], ["", 9, ["Plan agreed"],
    { label: "Architect", worker: "codex", instructions: "Plans", read_only: true, keeps_plan: true }]);
});

test("routine messages wait behind 'every message'; questions, ends and problems never do", () => {
  const dec = (action, extra = {}) => bubbleFor({ type: "decision", body: { action, assessment: "x", ...extra } }, "R");
  assert.deepEqual([dec("send").detail, dec("ask", { question: "?" }).detail, dec("done").detail, dec("fail").detail], [true, false, false, false]);
  const note = (text) => bubbleFor({ type: "note", from: "terminall", body: { text } }, "R");
  assert.equal(note("Agent created. Plan the first step.").detail, true);
  assert.equal(note("Your last answer was refused: x").detail, false);
  assert.equal(note("Round 2's task didn't get an answer (it was blocked).").detail, false);
  assert.equal(note("Round 1's task was not sent. Write the next step again, taking the developer's reply into account.").detail, true);
  assert.equal(bubbleFor({ type: "report", body: { status: "unknown", problem: "No block." } }, "R").detail, false);
});

test("an agent's state reads as a short label, and a disabled Start points at what it needs", () => {
  assert.deepEqual(statusLabel({ state: "waiting for you to approve the step" }), { label: "Waiting for you", tone: "attention" });
  assert.deepEqual(statusLabel({ state: "step under way", paused: true }), { label: "Paused", tone: "idle" });
  assert.deepEqual(statusLabel({ state: "done", paused: true, over: true }), { label: "Done", tone: "ok" });
  assert.deepEqual(statusLabel({ state: "planning the next step", thinking: true }), { label: "Thinking", tone: "active" });
  assert.equal(fieldFor(formProblem({ name: "", goal: "g", criteria: ["c"], projects: ["/a"], agents: ["claude"], rounds: 3 }, CUSTOM)), "name");
  assert.equal(fieldFor(formProblem({ name: "n", goal: "", criteria: ["c"], projects: ["/a"], agents: ["claude"], rounds: 3 }, CUSTOM)), "text");
  assert.equal(fieldFor(formProblem({ name: "n", goal: "g", criteria: [], projects: ["/a"], agents: ["claude"], rounds: 3 }, CUSTOM)), "checks");
  assert.equal(fieldFor(formProblem({ name: "n", goal: "g", criteria: ["c"], projects: [], agents: ["claude"], rounds: 3 }, CUSTOM)), "project");
  assert.equal(fieldFor(formProblem({ name: "n", goal: "g", criteria: ["c"], projects: ["/a"], agents: [], rounds: 3 }, CUSTOM)), "workers");
});

test("an agent needs you for a step, a question, or its background run asking; the list says which", () => {
  const cards = [{ id: "c1", state: "waiting for your answer" }, { id: "c2", state: "running in the background" }];
  const asking = { id: "a1", name: "Retry", state: "step under way", card: "c1", note: "Round 2: waiting" };
  const working = { id: "a2", name: "Docs", state: "step under way", card: "c2", goal: "Write docs" };
  const approve = { id: "a3", name: "Palette", state: "waiting for you to approve the step", card: "c3" };
  assert.equal(needsYou(asking, cards), true);
  assert.equal(needsYou(working, cards), false);
  assert.equal(needsYou({ ...approve, paused: true }, cards), false);
  assert.equal(waitingCount([asking, working, approve], cards), 2);
  assert.deepEqual(navRow(asking, cards), { name: "Retry", tone: "attention", label: "Asks you", need: true, line: "Round 2: waiting" });
  assert.deepEqual(navRow(working, cards), { name: "Docs", tone: "active", label: "Working", need: false, line: "Write docs" });
  assert.equal(navRow(approve, cards).label, "To approve");
});

test("the tab keeps what you chose while it exists, and never moves on a refresh", () => {
  const cards = [];
  const a = { id: "a1", state: "step under way" }, b = { id: "a2", state: "needs you" };
  assert.equal(pickSelected(null, [], cards), "new");
  assert.equal(pickSelected(null, [a, b], cards), "a2");             // the one that needs you first
  assert.equal(pickSelected("a1", [a, b], cards), "a1");             // your choice stays, even when another needs you
  assert.equal(pickSelected("types", [a], cards), "types");
  assert.equal(pickSelected("new", [a], cards), "new");
  assert.equal(pickSelected("gone", [a], cards), "a1");               // removed: the next one
  assert.equal(pickSelected("a9", [a], cards, "a9"), "a9");           // just started, not listed yet
});

test("the dock keeps a step only while it waits for you; once approved it is one line until its answer is read", () => {
  for (const state of ["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", "waiting for your answer"]) {
    assert.equal(dockMode({ state }), "decide", state);
  }
  for (const state of ["sending", "staged", "submitted", "running in the background", "delivered"]) {
    assert.equal(dockMode({ state }), "working", state);
  }
  assert.equal(dockMode(null), "");
  assert.equal(dockMode({ state: "delivered", retry: true }), "decide");          // you are asked to retry it
});

test("the line about a step under way says who has it and what it does", () => {
  const bg = { state: "running in the background", background: true, target: { provider: "Codex", label: "Codex · in the background (no window)" },
               progress: { status: "running in the background", doing: "Read README.md" } };
  assert.deepEqual(activityFor(bg, "Planner"), { text: "Planner · Codex in the background is working on it", doing: "Read README.md", tone: "" });
  const session = { state: "delivered", target: { provider: "Claude", label: "Claude · mobile-app (ttys003)" },
                    progress: { status: "idle", doing: "" } };
  assert.equal(activityFor(session).text, "Claude · mobile-app (ttys003) has answered. The agent is reading it.");
  assert.equal(activityFor({ ...session, progress: { status: "working", doing: "Edit app.ts" } }).doing, "Edit app.ts");
  assert.equal(activityFor({ ...session, state: "sending" }).text, "Sending the step to Claude · mobile-app (ttys003)…");
  assert.equal(activityFor({ ...bg, stopping: true }).text, "Stopping Codex in the background…");
  assert.equal(activityFor({ state: "sending" }).text, "Sending the step to its session…");
  const asks = activityFor({ ...session, progress: { status: "input?", doing: "" } });
  assert.equal(asks.tone, "ask");
  assert.match(asks.text, /asking something in its window/);
  assert.match(activityFor({ ...session, progress: { status: "closed" } }).text, /has closed/);
});

test("a blocked step counts as waiting for you, in the list too", () => {
  const cards = [{ id: "c1", state: "blocked" }];
  const a = { id: "a1", name: "Retry", state: "step under way", card: "c1", note: "Blocked" };
  assert.equal(stepOf(a, cards).id, "c1");
  assert.equal(needsYou(a, cards), true);
  assert.equal(navRow(a, cards).label, "Check the step");
  assert.equal(stepOf({ card: "" }, cards), null);
});

test("a divider starts each round of the conversation", () => {
  assert.equal(roundBreak(undefined, { round: 1 }), "Round 1");
  assert.equal(roundBreak(1, { round: 1 }), "");
  assert.equal(roundBreak(1, { round: 2 }), "Round 2");
  assert.equal(roundBreak(undefined, { round: 0 }), "");
});

test("what auto mode allowed, and when it was switched, is always shown in the conversation", () => {
  const note = (text) => bubbleFor({ type: "note", from: "terminall", body: { text } }, "R");
  assert.deepEqual([note("Auto mode allowed: run npm test.").detail, note("Auto mode allowed: run npm test.").tone], [false, "auto"]);
  assert.equal(note("Auto mode on: the agent approves its steps itself.").detail, false);
  assert.equal(note("Plan the next step.").detail, true);                         // a routine note waits for All messages
});

test("in auto mode a step to approve or a run's request is the agent's to take care of, not a card for you", () => {
  const goingOn = { mode: "auto", state: "step under way", card: "c1" };
  assert.equal(autoGoesOn(goingOn), true);
  assert.equal(autoGoesOn({ ...goingOn, paused: true }), false);
  assert.equal(autoGoesOn({ ...goingOn, state: "waiting for you to approve the step" }), false);   // it may not approve this one
  assert.equal(autoGoesOn({ ...goingOn, mode: "ask" }), false);
  assert.equal(dockMode({ state: "awaiting approval" }, true), "working");
  assert.equal(dockMode({ state: "waiting for your answer", running: true }, true), "working");
  assert.equal(dockMode({ state: "blocked" }, true), "decide");                       // what didn't go through is yours
  assert.equal(needsYou(goingOn, [{ id: "c1", state: "waiting for your answer", running: true }]), false);
  assert.equal(needsYou({ ...goingOn, mode: "ask" }, [{ id: "c1", state: "waiting for your answer", running: true }]), true);
  const bg = { background: true, target: { provider: "Codex" } };
  assert.equal(activityFor({ ...bg, state: "awaiting approval" }).text, "Auto mode is approving the step for Codex in the background…");
  assert.equal(activityFor({ ...bg, state: "waiting for your answer" }).text, "Auto mode is allowing what Codex in the background asks…");
});

test("a request the safety check left for you stops auto mode there, and the dock says why", () => {
  const a = { mode: "auto", state: "step under way", card: "c1", held: [{ id: "r1", why: "it pushes to a remote" }] };
  const cards = [{ id: "c1", state: "waiting for your answer", running: true }];
  assert.equal(autoGoesOn(a), false);
  assert.equal(needsYou(a, cards), true);
  assert.equal(heldLine(a), "Auto mode didn't allow this because it pushes to a remote. Allow or deny it yourself.");
  assert.equal(heldLine({ held: [] }), "");
  const note = bubbleFor({ type: "note", from: "terminall", body: { text: "Auto mode left this for you: run git push — it pushes to a remote." } }, "R");
  assert.deepEqual([note.tone, note.detail], ["warn", false]);
});
