import { describe, expect, it } from "vitest";
import { signInNeeded } from "@shared/agentAccounts";
import type { Json } from "../json";
import { cliError } from "./cli";
import { ProviderError, type Provider } from "./plan";
import type { Supervisor } from "./supervisorSystem";
import { defaultAgent, type AgentSettings } from "../config/agentSettings";
import { agentAction } from "./agentActions";
import { AgentService, OFF } from "./agentService";
import { answers, approveAndSend, CHAIN_REQUEST, Runs, settle, testChat } from "./chatTesting";
import { ASKING, AWAITING, DELIVERED, RUNNING } from "./drafts";
import { CODE, REQUEST } from "./fixtures";
import { APPROVAL } from "./missions";
import { approval, finished, started } from "./runs";
import { ScriptedSupervisor } from "./scriptedSupervisor";
import { Agents } from "./supervisor";

function service(settings: Partial<AgentSettings> = { enabled: true }, demo = false,
  o: { provider?: Provider; supervisor?: Supervisor; chat?: Parameters<typeof testChat>[0] } = {}) {
  const t = testChat({ ...(o.chat ?? {}), ...(o.provider ? { provider: o.provider } : {}) });
  const agents = new Agents({ chat: t.chat, supervisor: async () => o.supervisor ?? new ScriptedSupervisor(),
    paths: { home: "/Users/test", realpath: (p) => p } });
  const notified: [string, string][] = [];
  let n = 0;
  const s = new AgentService({ chat: t.chat, agents, settings: { ...defaultAgent(), ...settings }, demo,
    notify: (title, message) => notified.push([title, message]), newId: () => `r${++n}` });
  return { ...t, s, agents, notified, act: (kind: string, args: object) => agentAction(s, kind, args) };
}

describe("the window's calls", () => {
  it("are refused while General Agent Chat is off, and the view shows only the provider", async () => {
    const { s, act } = service({ enabled: false });
    expect(await act("agentDraft", { request: "x" })).toEqual({ error: OFF });
    expect(await act("agentsCreate", { data: {} })).toEqual({ error: OFF });
    expect(await act("agentsDescribe", { text: "x" })).toEqual({ error: OFF });
    expect(s.view()).toEqual({ enabled: false, provider: "fake", providerLabel: "Built-in splitter (no AI)", model: "", demo: false });
    expect(s.summary()).toBeNull();
  });

  it("show Grok as the provider and the supervisor, with its drafting model", () => {
    const { s } = service({ enabled: true, provider: "grok", grok_model: "grok-4" });
    expect(s.view()).toMatchObject({ provider: "grok", providerLabel: "Grok (your subscription)", model: "grok-4",
      supervisor: "Grok (your subscription)" });
  });

  it("draft in the background, and the window matches how its request ended by the id", async () => {
    const { s, act } = service();
    expect(await act("agentDraft", { request: "  " })).toEqual({ error: "Write a request first." });
    expect(await act("agentDraft", { request: REQUEST })).toEqual({ started: true, id: "r1" });
    await s.idle();
    const view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.drafted).toEqual({ r1: { ok: true, error: "" } });
    expect(view.cards.length).toBe(2);
    expect(s.takeNotices()).toEqual([{ title: "Agent", message: "2 task cards drafted — review them before sending.",
      severity: "information", timeout: 5 }]);
  });

  it("approve a card as shown and send it, telling where it got to", async () => {
    const { s, act, chat } = service();
    await chat.draft(REQUEST);
    const card = chat.cards.find((c) => c.project === "terminall")!;
    expect(await act("agentApprove", { cardId: card.id, prompt: "old", sid: card.target!.sid })).toEqual({
      error: "The card changed since it was shown — check it, then approve again." });
    expect(await act("agentApprove", { cardId: card.id, prompt: card.prompt(), sid: card.target!.sid })).toEqual({ ok: true });
    await s.idle();
    expect(card.state).toBe(DELIVERED);
    expect(s.takeNotices()[0].message).toBe("[terminall] delivered: terminall-7 recorded the prompt.");
  });

  it("approve all ready cards the page showed, and say why none went while a chain runs", async () => {
    const { s, act, chat } = service();
    await chat.draft(REQUEST);
    const rows = chat.cards.map((c) => [c.id, c.prompt(), c.target!.sid]);
    expect(await act("agentApproveReady", { shown: [...rows, "junk", [1]] })).toEqual({ approved: 2 });
    await s.idle();
    const { chat: other, s: s2, act: act2 } = service();
    await other.draft(CHAIN_REQUEST);
    const first = other.cards.find((c) => c.step === 1)!;
    expect(await act2("agentApproveChain", { chain: first.chain, mode: "auto", revision: other.revision(first.chain) }))
      .toEqual({ ok: true, sending: 1 });
    await s2.idle();
    await other.draft("Add a command palette to Terminall");
    const card = other.cards.find((c) => !c.chain)!;
    const r = await act2("agentApproveReady", { shown: [[card.id, card.prompt(), card.target!.sid]] }) as { approved: number; error: string };
    expect(r.approved).toBe(0);
    expect(r.error).toMatch(/^Approvals are paused/);
  });

  it("make cards from a chain template, and describe, create, steer and remove agents", async () => {
    const { s, act, chat } = service();
    expect(await act("agentLaunchChain", { steps: [{ agent: "codex", text: "Review it", after: -1 },
      { agent: "claude", text: "Fix it", after: 0 }], root: `${CODE}/terminall`, source: "From the library: Review" }))
      .toEqual({ cards: 2 });
    expect(chat.cards.map((c) => [c.step, c.source])).toEqual([[1, "From the library: Review"], [2, "From the library: Review"]]);
    expect(await act("agentsDescribe", { text: "x".repeat(4001) })).toEqual({ error: "The description is 4,001 characters; the limit is 4,000." });
    expect(await act("agentsDescribe", { text: "In terminall, add a palette." })).toEqual({ started: true, id: "r1" });
    await s.idle();
    const view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.described.r1.ok).toBe(true);
    const created = await act("agentsCreate", { data: { name: "Palette", goal: "Ship it", criteria: "Tests pass",
      projects: [`${CODE}/terminall`], agents: ["claude"] } }) as { id: string };
    expect(await act("agentsMode", { id: created.id, auto: true })).toEqual({ ok: true });
    expect(await act("agentsPause", { id: created.id, paused: true })).toEqual({ ok: true });
    expect(await act("agentsStop", { id: created.id })).toEqual({ ok: true });
    expect(await act("agentsRemove", { id: created.id })).toEqual({ ok: true, removed: 0 });
    expect(await act("agentTypeDelete", { id: "custom" })).toEqual({ error: "A built-in agent type can't be deleted." });
    expect(await act("nope", {})).toEqual({ error: "Unknown call nope." });
  });
});

describe("an agent whose sign-in expired", () => {
  /** A supervisor that fails its first `fails` calls because Grok's sign-in expired, then answers as the scripted one. */
  const signedOut = (fails: number): Supervisor => {
    const scripted = new ScriptedSupervisor();
    return Object.assign(Object.create(scripted) as Supervisor, {
      label: "Grok (your subscription)",
      ask: async (system: string, text: string, schema: Json) => {
        if (fails-- > 0) throw cliError("grok", 1, "Error: 401 Unauthorized (token ••••)");
        return scripted.ask(system, text, schema);
      },
    });
  };

  it("drafting says so, marked with the drafting agent, in the request, its result and the notice", async () => {
    const provider = { name: "codex", label: "Codex", plan: async () => { throw cliError("codex", 1, "refresh token expired for ada@example.com"); } };
    const { s, act } = service({ enabled: true }, false, { provider });
    expect(await act("agentDraft", { request: REQUEST })).toEqual({ started: true, id: "r1" });
    await s.idle();
    const view = s.view();
    if (!view.enabled) throw new Error("off");
    const safe = "Codex sign-in expired. Sign in again.";
    expect(view.drafted).toEqual({ r1: { ok: false, error: safe, signIn: signInNeeded("codex") } });
    expect(view.requests.at(-1)).toMatchObject({ error: safe, signIn: signInNeeded("codex") });
    expect(JSON.stringify(view)).not.toContain("ada@example.com");
    expect(s.takeNotices()).toEqual([{ title: "Agent", message: safe, severity: "warning", timeout: 8, signIn: signInNeeded("codex") }]);
  });

  it("drafting that fails for another reason carries no marker", async () => {
    const provider = { name: "codex", label: "Codex", plan: async () => { throw new ProviderError("Codex couldn't answer (exit code 1)."); } };
    const { s, act } = service({ enabled: true }, false, { provider });
    await act("agentDraft", { request: REQUEST });
    await s.idle();
    const view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.drafted).toEqual({ r1: { ok: false, error: "Codex couldn't answer (exit code 1)." } });
    expect(view.requests.at(-1)!.signIn).toBeNull();
  });

  it("filling in the form and supervising say so, marked with the supervisor's agent, and a reply asks again", async () => {
    const { s, act } = service({ enabled: true }, false, { supervisor: signedOut(2) });
    await act("agentsDescribe", { text: "In terminall, add a palette." });
    await s.idle();
    let view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.described.r1).toMatchObject({ ok: false, error: "Grok sign-in expired. Sign in again.", signIn: signInNeeded("grok") });
    const created = await act("agentsCreate", { data: { name: "Palette", goal: "Ship it", criteria: "Tests pass",
      projects: [`${CODE}/terminall`], agents: ["claude"] } }) as { id: string };
    s.tick();
    await s.idle();
    view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.agents[0]).toMatchObject({ state: "needs you", signIn: signInNeeded("grok") });
    expect(s.takeNotices().find((n) => n.message.startsWith("[Palette]"))).toMatchObject({ signIn: signInNeeded("grok") });
    expect(await act("agentsReply", { id: created.id, text: "" })).toEqual({ ok: true });
    s.tick();
    await s.idle();
    view = s.view();
    if (!view.enabled) throw new Error("off");
    expect([view.agents[0].state, view.agents[0].signIn]).toEqual(["waiting for you to approve the step", null]);
  });
});

describe("after every refresh", () => {
  it("tells a step ready for approval, with a notification, and moves the agents on", async () => {
    const { s, chat, world, notified } = service();
    await chat.draft(CHAIN_REQUEST);
    const [first, second] = [...chat.cards].sort((a, b) => a.step - b.step);
    chat.approveChain(first.chain, "steps", null);
    chat.approve(first.id);
    await chat.send(first);
    answers(world, world.codex, "A report.");
    s.tick();
    expect(second.state).toBe(AWAITING);
    const message = `Step 2 for terminall has the answer of step 1: review and approve it.`;
    expect(s.takeNotices().map((n) => n.message)).toContain(message);
    expect(notified).toContainEqual(["terminALL · Next step ready", message]);
  });

  it("starts each agent's supervisor round in the background and tells when one needs you", async () => {
    const { s, act } = service();
    await act("agentsCreate", { data: { name: "Palette", goal: "Ship it", criteria: "Tests pass",
      projects: [`${CODE}/terminall`], agents: ["claude"] } });
    s.tick();
    await s.idle();
    const view = s.view();
    if (!view.enabled) throw new Error("off");
    expect(view.agents[0].state).toBe("waiting for you to approve the step");
    expect(s.takeNotices().map((n) => n.message)).toContain("[Palette] Round 1 is ready.");
  });

  it("in the demo, has the chat on with the built-in splitter and the demo supervisor", () => {
    const { s } = service({ enabled: false, provider: "claude-code" }, true);
    const view = s.view();
    expect(view).toMatchObject({ enabled: true, provider: "fake", demo: true, supervisor: "Built-in demo supervisor (no AI)" });
  });
});

describe("an agent's steps", () => {
  /** An agent in mobile-app, which has no window open, so its steps run in the background: its first step running. */
  async function stepRunning(mode: "ask" | "auto") {
    const runs = new Runs();
    const t = service({ enabled: true }, false, { chat: { runner: runs.runner } });
    t.world.codex.live = false;
    const { id } = await t.act("agentsCreate", { data: { name: "Palette", goal: "Ship it in mobile-app", criteria: "Tests pass",
      projects: [`${CODE}/mobile-app`], agents: ["claude"], mode } }) as { id: string };
    t.s.tick();
    await t.s.idle();
    const m = t.agents.find(id)!;
    if (mode === "ask") {
      expect(m.state).toBe(APPROVAL);
      expect(await approveAndSend(t.chat, t.chat.find(m.card)!)).toBe(RUNNING);
    } else {
      t.s.tick();
      await t.s.idle();
    }
    const card = t.chat.find(m.card)!;
    expect([card.owner, card.state]).toEqual([id, RUNNING]);
    t.s.takeNotices();
    t.notified.length = 0;
    return { ...t, m, card, run: runs.made[0] };
  }

  it("in auto mode, tell nothing of what the run asks and allows, nor of its end: the agent tells how it went", async () => {
    const { s, card, run, notified } = await stepRunning("auto");
    run.emit(started("s-1"));
    run.emit(approval("a1", "command", "run npm test", "$ npm test"));
    expect(card.state).toBe(ASKING);
    s.tick();
    expect(run.answers).toEqual([["a1", true]]);
    run.emit(finished(true, "Done."));
    await settle();
    s.tick();
    expect(card.state).toBe(DELIVERED);
    expect(s.takeNotices().map((n) => n.message).filter((m) => m.startsWith("[mobile-app]"))).toEqual([]);
    expect(notified.filter(([title]) => /Finished|Waiting for your answer|stopped/.test(title))).toEqual([]);
  });

  it("in auto mode, tell once what the safety check left for you", async () => {
    const { s, run, notified } = await stepRunning("auto");
    run.emit(approval("a1", "command", "run git push origin main", "git push origin main"));
    s.tick();
    s.tick();
    expect(run.answers).toEqual([]);
    const message = "[Palette] asks to run git push origin main — it pushes to a remote. Allow or deny it.";
    expect(s.takeNotices().map((n) => n.message)).toEqual([message]);
    expect(notified).toEqual([["terminALL · Agent needs you", message]]);
  });

  it("asked step by step, tell what the run asks, as nobody else answers it", async () => {
    const { s, run, notified } = await stepRunning("ask");
    run.emit(approval("a1", "command", "run npm test", "$ npm test"));
    s.tick();
    expect(s.takeNotices().map((n) => n.message)).toEqual(["[mobile-app] asks to run npm test"]);
    expect(notified).toEqual([["terminALL · Waiting for your answer", "[mobile-app] asks to run npm test"]]);
  });

  it("leave a card of General Agent Chat told as before", async () => {
    const runs = new Runs();
    const { s, chat, world, notified } = service({ enabled: true }, false, { chat: { runner: runs.runner } });
    world.codex.live = false;
    await chat.draft("In mobile-app fix the login bug");
    expect(await approveAndSend(chat, chat.cards[0])).toBe(RUNNING);
    runs.made[0].emit(finished(true, "Fixed."));
    await settle();
    s.tick();
    expect(notified.map(([title]) => title)).toEqual(["terminALL · Finished"]);
  });
});
