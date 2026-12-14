import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AgentChat } from "./chat";
import { answers, approveAndSend, byProject, CHAIN_REQUEST, RULES, testChat, type TestChat } from "./chatTesting";
import { attach, AWAITING, CHAIN_AUTO, CHAIN_STEPS, DELIVERED, MAX_INPUT, SENDING, UNCERTAIN, WAITING, type Card } from "./drafts";
import { CODE, CODEX_SID, FakeSession, REQUEST } from "./fixtures";

async function chain(options = {}): Promise<TestChat & { first: Card; second: Card }> {
  const t = testChat({ rules: RULES, ...options });
  await t.chat.draft(CHAIN_REQUEST);
  const [first, second] = [...t.chat.cards].sort((a, b) => a.step - b.step);
  return { ...t, first, second };
}

const ongoing = (chat: AgentChat) => chat.view().chains[0];

describe("a chain", () => {
  it("waits for its approval, then for the earlier step's answer, which is attached before the rules", async () => {
    const { chat, world, writer, first, second } = await chain();
    expect([first.step, second.step, second.after, first.target!.agent, second.target!.agent]).toEqual([1, 2, first.id, "codex", "claude"]);
    expect(second.state).toBe(WAITING);
    expect(chat.approve(first.id).why).toMatch(/^Approve the chain first/);
    expect(chat.approveChain(first.chain, CHAIN_STEPS, chat.revision(first.chain)).ok).toBe(true);
    expect(chat.approve(second.id).why).toBe("This step waits for the earlier step's answer.");
    expect(await approveAndSend(chat, first)).toBe(DELIVERED);
    expect(chat.advance()).toEqual([]);
    expect(second.note).toContain("finish step 1");
    answers(world, world.codex, "Improvements:\n- Faster search\n\nNew features:\n- Export to CSV");
    expect(chat.advance()).toEqual([[second, false]]);
    expect(second.state).toBe(AWAITING);
    expect(second.prompt()).toContain("Result of the earlier step (Codex · mobile-app (ttys002)): Improvements: - Faster search  New features: - Export to CSV");
    expect(second.prompt().endsWith(` Rules: ${RULES}`)).toBe(true);
    expect(await approveAndSend(chat, second)).toBe(DELIVERED);
    expect(writer.calls.at(-2)).toEqual(["type", "ttys001", second.prompt()]);
  });

  it("approved to run by itself sends each step when the earlier one has answered", async () => {
    const { chat, world, writer, first, second } = await chain();
    const { ok, send } = chat.approveChain(first.chain, CHAIN_AUTO, chat.revision(first.chain));
    expect([ok, send]).toEqual([true, [first]]);
    expect(await chat.send(first)).toBe(DELIVERED);
    answers(world, world.codex, "A short report.");
    expect(chat.advance()).toEqual([[second, true]]);
    expect(second.state).toBe(SENDING);
    expect(await chat.send(second)).toBe(DELIVERED);
    expect(writer.calls.at(-2)![2]).toContain("A short report.");
  });

  it("hands nothing on from an interrupted step", async () => {
    const { chat, world, first, second } = await chain();
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    answers(world, world.codex, "Half a rep", true);
    expect(chat.advance()).toEqual([]);
    expect(second.input).toBe("");
    expect(second.note).toContain("interrupted");
  });

  it("is approved for its steps' text and sessions: a change takes the approval back", async () => {
    const { chat, first, second } = await chain();
    const shown = chat.revision(first.chain);
    expect(chat.approveChain(first.chain, CHAIN_STEPS, shown).ok).toBe(true);
    expect(chat.chooseTarget(second.id, second.target!.sid)).toEqual({ ok: true });
    expect(second.chainMode).toBe(CHAIN_STEPS);                           // the same session
    chat.edit(second.id, { goal: "Implement only the first item of the report" });
    expect([first.chainMode, second.chainMode]).toEqual(["", ""]);
    expect(chat.approveChain(first.chain, CHAIN_AUTO, shown).why).toMatch(/^The chain changed/);
    expect(chat.approveChain(first.chain, CHAIN_AUTO, chat.revision(first.chain)).ok).toBe(true);
  });

  it("stops running by itself after a later edit, until it is approved again", async () => {
    const { chat, world, first, second } = await chain();
    chat.approveChain(first.chain, CHAIN_AUTO, chat.revision(first.chain));
    await chat.send(first);
    chat.edit(second.id, { constraints: ["Only touch README.md"] });
    answers(world, world.codex, "A short report.");
    expect(chat.advance()).toEqual([]);
    expect([second.state, second.chainMode]).toEqual([WAITING, ""]);
  });

  it("never sends a cut answer unseen, even approved to run by itself", async () => {
    const { chat, world, first, second } = await chain();
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    answers(world, world.codex, "start " + "x".repeat(MAX_INPUT) + " the report");
    expect(chat.advance()).toEqual([[second, false]]);
    expect(second.state).toBe(AWAITING);
    expect(second.note).toContain("too long and its start was cut");
    attach(second, "start " + "x".repeat(MAX_INPUT) + " the report", "Codex · mobile-app");
    expect(second.inputCut).toBe(17);
    expect(second.prompt()).toContain("[its first 17 characters were cut; they are in that session]: xxx");
  });

  it("loses the steps that need a removed step, and comes off the list whole once no step is on its way", async () => {
    const one = await chain();
    expect(one.chat.remove(one.first.id)).toEqual({ ok: true, removed: 2 });
    const two = await chain();
    two.first.state = SENDING;
    expect((two.chat.removeChain(two.first.chain) as { error: string }).error).toContain("Step 1 of this chain is on its way");
    two.first.state = DELIVERED;
    expect(two.chat.removeChain(two.first.chain)).toEqual({ ok: true, removed: 2 });
  });

  it("is ongoing until its last turn is over, then completed, and says why in between", async () => {
    const { chat, world, first, second } = await chain();
    expect(ongoing(chat).reason).toBe("Step 1 of 2: drafted, approve the chain to start it.");
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    answers(world, world.codex, "A report.");
    chat.advance();
    await chat.send(second);
    expect(chat.complete()).toEqual([]);
    expect(ongoing(chat).reason).toBe("All 2 steps delivered; waiting for terminall-7 to finish the last one.");
    answers(world, world.claude, "Implemented.");
    expect(chat.complete()).toEqual([second]);
    const done = ongoing(chat);
    expect([done.status, done.route, done.steps]).toEqual(["completed", "mobile-app (Codex) → terminall (Claude)", 2]);
    expect(done.reason).toMatch(/^All 2 steps delivered; the last one finished at \d\d:\d\d\.$/);
  });

  it("whose last turn was interrupted stays ongoing", async () => {
    const { chat, world, first, second } = await chain();
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    answers(world, world.codex, "A report.");
    chat.advance();
    await chat.send(second);
    answers(world, world.claude, "Half", true);
    expect(chat.complete()).toEqual([]);
    expect(ongoing(chat).reason).toBe("All 2 steps delivered; the last one was interrupted in terminall-7.");
    expect(chat.paused()).toBeNull();                                    // it waits for you
  });

  it("restored without its earlier step isn't called completed", async () => {
    const { chat, first, second } = await chain();
    chat.cards = chat.cards.filter((c) => c.id !== first.id);
    second.state = DELIVERED;
    second.finished = 0;
    expect(chat.complete()).toEqual([]);
    expect(ongoing(chat).reason).toBe("Some of its steps are no longer kept, so terminALL can't confirm that it finished.");
  });

  it("pauses approvals while a step runs, and through an automatic hand-off", async () => {
    const { chat, world, first, second } = await chain();
    await chat.draft(REQUEST);
    const other = chat.cards.find((c) => !c.chain && c.project === "terminall")!;
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    expect(chat.paused()).toMatchObject({ chain: first.chain, step: 1, steps: 2 });
    expect(chat.approve(other.id).why).toMatch(/^Approvals are paused while step 1 of 2 of the chain for mobile-app is running/);
    expect(chat.approveReady()).toEqual([]);
    answers(world, world.codex, "A report.");
    chat.advance();
    expect(chat.paused()!.step).toBe(2);                                 // handed on, no gap
    await chat.send(second);
    answers(world, world.claude, "Done.");
    chat.complete();
    expect(chat.paused()).toBeNull();
    expect(chat.approve(other.id).ok).toBe(true);
  });
});

describe("delivery confirmed later", () => {
  it("turns an uncertain card delivered once its prompt shows in the record, without sending again", async () => {
    const { chat, world, writer } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    writer.onSubmit = () => {};                                           // the session records nothing yet
    expect(await approveAndSend(chat, t)).toBe(UNCERTAIN);
    const typed = writer.calls.length;
    world.record("ttys001", t.sentText);
    expect(chat.reconcile()).toEqual([t]);
    expect(t.state).toBe(DELIVERED);
    expect(t.note).toContain("(confirmed later)");
    expect(writer.calls.length).toBe(typed);
  });

  it("calls two new copies of the prompt ambiguous, once", async () => {
    const { chat, world, writer } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    writer.onSubmit = () => {};
    await approveAndSend(chat, t);
    world.record("ttys001", t.sentText);
    world.record("ttys001", t.sentText);
    expect(chat.reconcile()).toEqual([]);
    expect(t.note).toContain("appears more than once");
  });
});

describe("chains and approvals", () => {
  it("approve all admits one chain step and stops there", async () => {
    const t = testChat();
    await t.chat.draft(REQUEST);
    await t.chat.draft(CHAIN_REQUEST);
    const first = t.chat.cards.find((c) => c.chain && c.step === 1)!;
    t.chat.approveChain(first.chain, CHAIN_STEPS, null);
    expect(t.chat.approveReady()).toEqual([first]);
    expect(t.chat.cards.filter((c) => !c.chain).map((c) => c.state)).toEqual([AWAITING, AWAITING]);
  });

  it("cards on their own are not chains", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    expect(chat.view().chains).toEqual([]);
  });

  it("takes the chain's approval back when a step's session changes", async () => {
    const { chat, world, first, second } = await chain();
    world.sessions.push(new FakeSession("s-2", "terminall-8", "claude", 78, "ttys006", `${CODE}/terminall`));
    chat.approveChain(first.chain, CHAIN_STEPS, null);
    chat.view();                                                          // the new session is offered
    expect(chat.chooseTarget(second.id, "s-2")).toEqual({ ok: true });
    expect([first.chainMode, second.chainMode]).toEqual(["", ""]);
  });

  it("stays completed after a restart and once its session closes", async () => {
    const inboxPath = join(mkdtempSync(join(tmpdir(), "terminall-chain-")), "agent-inbox.json");
    const { chat, world, first, second } = await chain({ inboxPath });
    chat.approveChain(first.chain, CHAIN_AUTO, null);
    await chat.send(first);
    answers(world, world.codex, "A report.");
    chat.advance();
    await chat.send(second);
    answers(world, world.claude, "Done.");
    chat.complete();
    world.claude.live = false;
    const again = testChat({ inboxPath, world });
    expect(ongoing(again.chat).status).toBe("completed");
  });
});

describe("approving and saving", () => {
  it("saves once for a direct approval that is taken, and not for one that is refused", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    const saves = vi.spyOn(chat, "save");
    expect(chat.approve("card-99")).toEqual({ ok: false, why: "No such card.", card: null });
    expect(chat.approve(t.id)).toEqual({ ok: true, why: "", card: t });
    expect([t.state, t.approved]).toEqual([SENDING, t.binding()]);
    expect(chat.approve(t.id)).toEqual({ ok: false, why: "This card is already on its way.", card: null });
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it("saves once for all the cards approved together, and not at all when none is", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    const saves = vi.spyOn(chat, "save");
    expect(chat.approveReady().map((c) => c.id)).toEqual(chat.cards.map((c) => c.id));
    expect(saves).toHaveBeenCalledTimes(1);
    expect(chat.approveReady()).toEqual([]);
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it("saves once when a chain is approved, its first step approved with it, and once when a step is handed on", async () => {
    const { chat, world, first, second } = await chain();
    const saves = vi.spyOn(chat, "save");
    expect(chat.approveChain(first.chain, CHAIN_AUTO, null)).toEqual({ ok: true, why: "", send: [first] });
    expect([first.state, second.state, saves.mock.calls.length]).toEqual([SENDING, WAITING, 1]);
    await chat.send(first);
    const sent = saves.mock.calls.length;
    answers(world, world.codex, "A report.");
    expect(chat.advance()).toEqual([[second, true]]);
    expect([second.state, saves.mock.calls.length]).toEqual([SENDING, sent + 1]);
  });

  it("refuses a card whose prompt or session changed since it was shown, alone or together", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    const { terminall: t, "mobile-app": p } = byProject(chat);
    const saves = vi.spyOn(chat, "save");
    const changed = "The card changed since it was shown — check it, then approve again.";
    expect(chat.approve(t.id, false, ["an older prompt", t.target!.sid])).toEqual({ ok: false, why: changed, card: null });
    expect(chat.approve(t.id, false, [t.prompt(), p.target!.sid])).toEqual({ ok: false, why: changed, card: null });
    expect(chat.approveReady(new Map([[t.id, [t.prompt(), "another session"]]]))).toEqual([]);
    expect(chat.approveReady(new Map([[p.id, ["an older prompt", p.target!.sid]]]))).toEqual([]);
    expect([t.state, p.state, t.approved, p.approved, saves.mock.calls.length]).toEqual([AWAITING, AWAITING, "", "", 0]);
    expect(chat.approveReady(new Map([[t.id, [t.prompt(), t.target!.sid]], [p.id, [p.prompt(), CODEX_SID + "-old"]]])))
      .toEqual([t]);
    expect([p.state, saves.mock.calls.length]).toEqual([AWAITING, 1]);
  });

  it("approving all stops at the first chain step it approves: the cards before it go, those after it wait", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    await chat.draft(CHAIN_REQUEST);
    await chat.draft(REQUEST);
    const first = chat.cards.find((c) => c.chain && c.step === 1)!;
    chat.approveChain(first.chain, CHAIN_STEPS, null);
    const saves = vi.spyOn(chat, "save");
    const [newer1, newer2, , , older1, older2] = chat.cards;
    expect(chat.cards.map((c) => c.id)).toEqual(["card-5", "card-6", "card-3", "card-4", "card-1", "card-2"]);
    expect(chat.approveReady()).toEqual([newer1, newer2, first]);
    expect([older1.state, older2.state, saves.mock.calls.length]).toEqual([AWAITING, AWAITING, 1]);
    expect(chat.paused()).toMatchObject({ chain: first.chain, step: 1 });
    expect(chat.approveReady()).toEqual([]);
    expect(saves).toHaveBeenCalledTimes(1);
  });
});
