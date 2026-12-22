import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../git/snapshot";
import { approveAndSend, byProject, FakeGit, Runs, settle, testChat } from "./chatTesting";
import { ASKING, AWAITING, BLOCKED, CHAIN_AUTO, DELIVERED, FAILED, newCard, RUNNING, SUB_AGENTS, WAITING, type Card } from "./drafts";
import { noteSubAgent } from "./chatRuns";
import { CODE, REQUEST } from "./fixtures";
import { signInNeeded } from "@shared/agentAccounts";
import { AgentNotices } from "./agentNotices";
import { cardFromJson, cardToJson } from "./cardJson";
import { activity, approval, finished, message, RunError, started } from "./runs";

const MOBILE_APP = `${CODE}/mobile-app`;

/** A chat whose mobile-app has no window open, so its cards run in the background. */
function background(runs = new Runs(), options = {}) {
  const t = testChat({ runner: runs.runner, ...options });
  t.world.codex.live = false;
  return { ...t, runs };
}

async function twoCards(runs = new Runs(), sameFolder = true, options = {}) {
  const t = background(runs, options);
  if (sameFolder) {
    await t.chat.draft("In mobile-app fix the login bug");
    await t.chat.draft("In mobile-app update the readme");
    const [first, second] = [...t.chat.cards].sort((a, b) => a.id.localeCompare(b.id));
    return { ...t, first, second };
  }
  await t.chat.draft(REQUEST);
  const { "mobile-app": first, terminall: second } = byProject(t.chat);
  expect(t.chat.chooseTarget(second.id, "background:claude")).toEqual({ ok: true });
  return { ...t, first, second };
}

const viewOf = (t: { chat: { view(): { cards: { id: string }[] } } }, card: Card) =>
  t.chat.view().cards.find((c) => c.id === card.id) as ReturnType<typeof import("./chatView").cardJson>;

describe("a card in the background", () => {
  it("runs once approved, asks here, and ends with its answer", async () => {
    const t = background();
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    expect([card.target!.sid, card.state]).toEqual(["background:claude", AWAITING]);
    expect(card.note).toContain("No window");
    expect(byProject(t.chat).terminall.target!.sid).not.toBe("background:claude");     // an open session comes first
    expect(t.runs.made).toEqual([]);
    const { card: c } = t.chat.approve(card.id, false, [card.prompt(), "background:claude"]);
    expect(await t.chat.send(c!)).toBe(RUNNING);
    const run = t.runs.made[0];
    expect([run.prompt, run.root, card.sentText]).toEqual([card.prompt(), MOBILE_APP, card.prompt()]);
    expect(t.chat.edit(card.id, { goal: "x" })).toHaveProperty("error");
    expect(t.chat.remove(card.id)).toHaveProperty("error");
    run.emit(started("s-9"));
    run.emit(activity("Read README.md"));
    run.emit(approval("a1", "command", "run npm test", "$ npm test"));
    expect(card.state).toBe(ASKING);
    expect(card.note).toContain("run npm test");
    expect(t.chat.takeNotices().map(([k]) => k)).toEqual(["approval"]);
    const view = viewOf(t, card);
    expect([view.background, view.running, view.approvals[0].detail]).toEqual([true, true, "$ npm test"]);
    expect(t.chat.summary().asking).toBe(1);
    expect(t.chat.answerRun(card.id, "a1", true)).toEqual({ ok: true });
    expect(run.answers).toEqual([["a1", true]]);
    expect(card.state).toBe(RUNNING);
    expect(t.chat.answerRun(card.id, "a1", true)).toHaveProperty("error");
    run.emit(message("Tests pass."));
    run.emit(finished(true, "Done: logging added."));
    await settle();
    expect([card.state, card.runAnswer, card.runSession]).toEqual([DELIVERED, "Done: logging added.", "s-9"]);
    expect(t.chat.runs.runs.size).toBe(0);
    expect(t.chat.takeNotices().map(([k]) => k)).toEqual(["finished"]);
    expect(card.runLog.map((x) => x[1])).toEqual(["activity", "asks", "allowed", "message"]);
  });

  it("can go to the other agent instead, and nothing is offered without an installed agent", async () => {
    const t = background();
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    expect(card.choices.map((c) => c.sid)).toEqual(expect.arrayContaining(["background:claude", "background:codex"]));
    expect(t.chat.chooseTarget(card.id, "background:codex")).toEqual({ ok: true });
    expect([card.target!.agent, card.state]).toEqual(["codex", AWAITING]);
    const none = background(new Runs([]));
    await none.chat.draft(REQUEST);
    expect(byProject(none.chat)["mobile-app"].target).toBeNull();
    expect(byProject(none.chat)["mobile-app"].note).toContain("No Claude Code or Codex session is open");
  });

  it("stopped or failed, can be retried", async () => {
    const t = background();
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    await approveAndSend(t.chat, card);
    expect(await t.chat.stopRun(card.id)).toEqual({ ok: true });
    expect(t.runs.made[0].stopped).toBe(true);
    expect([card.state, card.note.includes("You stopped")]).toEqual([FAILED, true]);
    expect(t.chat.approve(card.id).ok).toBe(false);                      // it ran before: only an explicit retry
    expect(await approveAndSend(t.chat, card, true)).toBe(RUNNING);
    t.runs.made[1].emit(finished(false, "", "the turn failed"));
    await settle();
    expect(card.state).toBe(FAILED);
    expect(card.note).toContain("the turn failed");
  });

  it("is stopped when its requests are denied 3 times in a row or 10 times in all, and counts again when retried", async () => {
    const t = background();
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    await approveAndSend(t.chat, card);
    const run = t.runs.made[0];
    const ask = (id: string, allow: boolean) => {
      run.emit(approval(id, "command", `run step ${id}`, `$ step ${id}`));
      expect(t.chat.answerRun(card.id, id, allow)).toEqual({ ok: true });
    };
    ask("a1", false);
    ask("a2", false);
    ask("a3", true);                                                      // an allowed one ends the row
    ask("a4", false);
    ask("a5", false);
    await settle();
    expect([run.stopped, card.state]).toEqual([false, RUNNING]);
    ask("a6", false);
    await settle();
    expect(run.stopped).toBe(true);
    expect([card.state, card.stoppedAt > 0]).toEqual([FAILED, true]);
    expect(card.note).toBe("terminALL stopped the background run: 3 of its requests in a row were denied. Check the project, "
      + "then retry it or remove the card.");
    expect(card.stopWhy).toBe("terminALL stopped the background run: 3 of its requests in a row were denied.");

    expect(await approveAndSend(t.chat, card, true)).toBe(RUNNING);      // a retry counts from nothing
    expect([card.deniedInRow, card.deniedInRun, card.stopWhy]).toEqual([0, 0, ""]);
    const again = t.runs.made[1];
    for (let i = 0; i < 10; i += 1) {
      again.emit(approval(`b${i}`, "command", `run b${i}`, `$ b${i}`));
      t.chat.answerRun(card.id, `b${i}`, i % 2 === 0);
    }
    await settle();
    expect(again.stopped).toBe(false);                                   // 5 denied, never 3 in a row
    for (let i = 10; i < 20; i += 1) {
      again.emit(approval(`b${i}`, "command", `run b${i}`, `$ b${i}`));
      t.chat.answerRun(card.id, `b${i}`, i % 2 === 0);
    }
    await settle();
    expect(again.stopped).toBe(true);
    expect(card.note).toContain("10 of its requests were denied");
  });

  it("closing terminALL stops every run", async () => {
    const t = background();
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    await approveAndSend(t.chat, card);
    await t.chat.stopAll();
    expect([t.runs.made[0].stopped, card.state, t.chat.runs.runs.size]).toEqual([true, FAILED, 0]);
  });

  it("that was going when terminALL stopped is never started again", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "terminall-runs-")), "inbox.json");
    const t = background(new Runs(), { inboxPath: path });
    await t.chat.draft(REQUEST);
    const card = byProject(t.chat)["mobile-app"];
    await approveAndSend(t.chat, card);
    t.runs.made[0].emit(approval("a1", "command", "run make", "make"));
    expect(JSON.parse(readFileSync(path, "utf8")).cards.some((c: { state: string }) => c.state === ASKING)).toBe(true);
    const again = testChat({ runner: t.runs.runner, inboxPath: path, world: t.world });
    const restored = again.chat.find(card.id)!;
    expect([restored.state, restored.runApprovals]).toEqual([AWAITING, []]);
    expect(restored.note).toContain("ran in the background before");
    expect(restored.log.some(([, , note]) => note.includes("stopped the run too"))).toBe(true);
    expect(restored.runChanges).toMatchObject({ state: "incomplete" });
    expect(again.chat.approve(card.id).ok).toBe(false);
    expect(again.chat.approve(card.id, true).ok).toBe(true);
    const saved = JSON.parse(readFileSync(path, "utf8"));
    for (const c of saved.cards) delete c.run_start, delete c.run_changes;
    writeFileSync(path, JSON.stringify(saved));
    const old = testChat({ inboxPath: path, world: t.world });
    expect(viewOf(old, old.chat.find(card.id)!).runChanges).toBeNull();
  });
});

describe("a chain in the background", () => {
  const REVIEW = "Ask codex to review mobile-app, then ask claude to fix what it found in mobile-app";

  it("takes a step's answer from its run", async () => {
    const t = background();
    await t.chat.draft(REVIEW);
    const [first, second] = t.chat.cards.filter((c) => c.chain).sort((a, b) => a.step - b.step);
    expect([first.target!.sid, second.target!.sid, second.state]).toEqual(["background:codex", "background:claude", WAITING]);
    expect(t.chat.approveChain(first.chain, CHAIN_AUTO, t.chat.revision(first.chain)).send).toEqual([first]);
    await t.chat.send(first);
    t.runs.made[0].emit(finished(true, "Found two bugs: A and B."));
    await settle();
    expect(t.chat.advance()).toEqual([[second, true]]);
    expect(second.input).toBe("Found two bugs: A and B.");
    expect(second.inputFrom).toContain("in the background");
    expect(await t.chat.send(second)).toBe(RUNNING);
    expect(t.runs.made[1].prompt).toContain("Found two bugs");
    expect(t.chat.complete()).toEqual([]);
    t.runs.made[1].emit(finished(true, "Fixed A and B."));
    await settle();
    expect(t.chat.complete()).toEqual([second]);
  });

  it("keeps what a run says about the plan's usage, for every agent", async () => {
    const t = background();
    await t.chat.draft(REVIEW);
    const [first] = t.chat.cards.filter((c) => c.chain).sort((a, b) => a.step - b.step);
    t.chat.approveChain(first.chain, CHAIN_AUTO, t.chat.revision(first.chain));
    await t.chat.send(first);
    const resetsAt = t.chat.clock() + 600;
    t.runs.made[0].emit({ type: "usage", provider: "codex", window: "primary", usedPercent: 100, resetsAt, status: "rejected" });
    await settle();
    expect(t.chat.usage.full("codex", t.chat.clock()).map((w) => w.window)).toEqual(["primary"]);
    expect(first.runLog.length).toBe(0);                                   // nothing is written on the card
  });

  it("pauses approvals, but its own questions are still answered, and stays listed while it runs", async () => {
    const t = background();
    await t.chat.draft(REVIEW);
    const [first, second] = t.chat.cards.filter((c) => c.chain).sort((a, b) => a.step - b.step);
    await t.chat.draft(REQUEST);
    const other = t.chat.cards.find((c) => !c.chain && c.project === "terminall")!;
    t.chat.approveChain(first.chain, CHAIN_AUTO, null);
    await t.chat.send(first);
    expect((t.chat.removeChain(first.chain) as { error: string }).error).toContain("on its way");
    t.runs.made[0].emit(approval("a1", "command", "run make", "make"));
    expect(t.chat.paused()!.step).toBe(1);
    expect(t.chat.approve(other.id).ok).toBe(false);
    expect(t.chat.answerRun(first.id, "a1", true)).toEqual({ ok: true });
    t.runs.made[0].emit(finished(true, "Found two bugs."));
    await settle();
    expect(t.chat.advance()).toEqual([[second, true]]);
    expect(t.chat.paused()!.step).toBe(2);
    expect(await t.chat.send(second)).toBe(RUNNING);
    expect(await t.chat.stopRun(second.id)).toEqual({ ok: true });
    expect([second.state, t.chat.paused()]).toEqual([FAILED, null]);
    expect(t.chat.approve(other.id).ok).toBe(true);
  });
});

describe("one run per folder", () => {
  it("never starts two runs in one folder, and frees it when the first ends", async () => {
    const t = await twoCards();
    await approveAndSend(t.chat, t.first);
    expect(await approveAndSend(t.chat, t.second)).toBe(BLOCKED);
    expect(t.second.note).toContain("Another background run is working in");
    t.runs.made[0].emit(finished(true, "ok"));
    await settle();
    expect(await approveAndSend(t.chat, t.second)).toBe(RUNNING);
    expect(t.runs.made.length).toBe(2);
  });

  it("starts one run when two approvals meet while the first is set up, and runs side by side in two folders", async () => {
    let go: () => void = () => {};
    const git = new FakeGit();
    git.snapshot = () => new Promise((resolve) => (go = () => resolve(null)));
    const t = await twoCards(new Runs(), true, { git });
    const a = t.chat.approve(t.first.id).card!, b = t.chat.approve(t.second.id).card!;
    const both = Promise.all([t.chat.send(a), t.chat.send(b)]);
    go();
    expect((await both).sort()).toEqual([BLOCKED, RUNNING]);
    expect(t.runs.made.length).toBe(1);
    const apart = await twoCards(new Runs(), false);
    const states = await Promise.all([apart.chat.send(apart.chat.approve(apart.first.id).card!),
      apart.chat.send(apart.chat.approve(apart.second.id).card!)]);
    expect([states, apart.chat.runs.held.size]).toEqual([[RUNNING, RUNNING], 2]);
  });

  it("keeps a stopping run's folder until its processes have ended", async () => {
    const t = await twoCards();
    await approveAndSend(t.chat, t.first);
    const run = t.runs.made[0];
    let end: () => void = () => {};
    run.cleanup = new Promise((resolve) => (end = resolve));
    const stopping = t.chat.stopRun(t.first.id);
    await settle();
    expect(run.stopped).toBe(true);
    expect([t.first.state, viewOf(t, t.first).stopping]).toEqual([RUNNING, true]);
    expect(t.first.note).toContain("Stopping");
    expect(await approveAndSend(t.chat, t.second)).toBe(BLOCKED);
    end();
    await stopping;
    expect([t.first.state, t.chat.runs.held.size]).toEqual([FAILED, 0]);
    expect(await approveAndSend(t.chat, t.second)).toBe(RUNNING);
  });

  it("keeps the folder reserved while processes outlive being stopped, or couldn't be checked", async () => {
    const t = await twoCards();
    await approveAndSend(t.chat, t.first);
    t.runs.made[0].left = [4321];
    await t.chat.stopRun(t.first.id);
    expect(t.first.note).toMatch(/^Cleanup incomplete.*4321/);
    expect([viewOf(t, t.first).cleanupIncomplete, viewOf(t, t.first).running]).toEqual([true, false]);
    expect(await approveAndSend(t.chat, t.second)).toBe(BLOCKED);
    expect(t.second.note).toContain("still running");
    t.runs.made[0].left = [];                                              // they ended
    expect(viewOf(t, t.first).cleanupIncomplete).toBe(false);
    expect(t.first.note).toContain("ended since");
    expect(await approveAndSend(t.chat, t.second)).toBe(RUNNING);

    const u = await twoCards();
    await approveAndSend(u.chat, u.first);
    u.runs.made[0].unsure = true;
    await u.chat.stopRun(u.first.id);
    expect(u.first.note).toMatch(/^Cleanup unverified/);
    expect(viewOf(u, u.first).cleanupUnverified).toBe(true);
    expect(await approveAndSend(u.chat, u.second)).toBe(BLOCKED);
    expect(u.second.note).toContain("couldn't check");
  });

  it("that failed for its agent's sign-in is marked with that agent, keeps its cleanup, and a retry clears it", async () => {
    const t = await twoCards();
    await approveAndSend(t.chat, t.first);
    const agent = t.runs.made[0].agent as "claude" | "codex";
    const safe = signInNeeded(agent).message;
    t.runs.made[0].left = [4321];
    t.runs.made[0].emit(finished(false, "", safe, [4321], false, agent));
    await settle();
    expect(t.first.state).toBe(FAILED);
    expect(t.first.note).toMatch(/^Cleanup incomplete.*4321/);
    expect(t.first.note).toContain(`The background run didn't finish: ${safe}`);
    expect(viewOf(t, t.first)).toMatchObject({ signIn: signInNeeded(agent), cleanupIncomplete: true, running: false });
    expect(await approveAndSend(t.chat, t.second)).toBe(BLOCKED);           // its processes still hold the folder
    const notices = new AgentNotices();
    for (const [kind, card] of t.chat.takeNotices()) notices.run(kind, card);
    expect(notices.take().at(-1)).toMatchObject({ severity: "warning", signIn: signInNeeded(agent) });
    expect(cardFromJson(JSON.parse(JSON.stringify(cardToJson(t.first))))!.signIn).toBe(agent);   // kept across a restart
    t.runs.made[0].left = [];
    expect(await approveAndSend(t.chat, t.first, true)).toBe(RUNNING);
    expect(viewOf(t, t.first).signIn).toBeNull();
    t.runs.made[1].emit(finished(false, "", "the turn failed"));
    await settle();
    expect([t.first.state, viewOf(t, t.first).signIn]).toEqual([FAILED, null]);
  });

  it("that can't start for its agent's sign-in is marked, and frees the folder", async () => {
    const runs = new Runs();
    const t = await twoCards(runs);
    const create = runs.runner.create.bind(runs.runner);
    runs.runner.create = (agent, root, sink) => {
      const run = create(agent, root, sink);
      run.start = async () => { throw new RunError(signInNeeded("codex").message, "codex"); };
      return run;
    };
    expect(await approveAndSend(t.chat, t.first)).toBe(FAILED);
    expect(t.first.note).toBe("Codex sign-in expired. Sign in again.");
    expect(viewOf(t, t.first).signIn).toEqual(signInNeeded("codex"));
    expect([t.chat.runs.held.size, t.chat.runs.runs.size]).toEqual([0, 0]);
  });

  it("frees the folder at once when the run can't start", async () => {
    const runs = new Runs();
    const t = await twoCards(runs);
    const create = runs.runner.create.bind(runs.runner);
    runs.runner.create = (agent, root, sink) => {
      const run = create(agent, root, sink);
      run.start = async () => { throw new RunError("claude isn't installed"); };
      return run;
    };
    expect(await approveAndSend(t.chat, t.first)).toBe(FAILED);
    expect(t.first.note).toContain("isn't installed");
    expect([t.chat.runs.held.size, t.chat.runs.runs.size]).toEqual([0, 0]);
    runs.runner.create = create;
    expect(await approveAndSend(t.chat, t.second)).toBe(RUNNING);
  });

  it("never starts a run stopped while it is set up, or when terminALL closes meanwhile", async () => {
    for (const stop of ["card", "all"]) {
      let go: () => void = () => {};
      const git = new FakeGit();
      git.snapshot = () => new Promise((resolve) => (go = () => resolve(null)));
      const t = await twoCards(new Runs(), true, { git });
      const sending = t.chat.send(t.chat.approve(t.first.id).card!);
      if (stop === "card") expect(await t.chat.stopRun(t.first.id)).toEqual({ ok: true });
      else await t.chat.stopAll();
      go();
      expect(await sending).toBe(FAILED);
      expect(t.runs.made[0].prompt).toBeNull();                            // created, never started
      expect(t.first.note).toContain("before it started");
      expect(t.chat.runs.held.size).toBe(0);
    }
  });

  it("ignores a late event of an earlier run on the retry", async () => {
    const t = await twoCards();
    await approveAndSend(t.chat, t.first);
    await t.chat.stopRun(t.first.id);
    await approveAndSend(t.chat, t.first, true);
    const [old, now] = t.runs.made;
    old.emit(message("from the old run"));
    (old as unknown as { onEvent: (e: unknown) => void }).onEvent(finished(false, "", "late"));
    await settle();
    expect([t.first.state, t.chat.runs.runs.get(t.first.id)]).toEqual([RUNNING, now]);
    expect(t.first.runLog.some((x) => x[2].includes("from the old run"))).toBe(false);
  });
});

describe("what a run changed", () => {
  const snap = (dirty: Record<string, string>, top = MOBILE_APP): Snapshot => ({ top, head: "abc", branch: "main", dirty, partial: false });

  it("is shown for each run, and a retry starts over", async () => {
    const git = new FakeGit();
    git.snaps.set(MOBILE_APP, snap({}));
    const t = await twoCards(new Runs(), true, { git });
    await approveAndSend(t.chat, t.first);
    expect(viewOf(t, t.first).runChanges).toBeNull();                       // recorded before it started
    expect((t.first.runStart.git as Snapshot).head).toBe("abc");
    git.snaps.set(MOBILE_APP, snap({ "a.py": "1" }));
    t.runs.made[0].emit(finished(false, "", "the turn failed"));
    await settle();
    expect(viewOf(t, t.first).runChanges).toMatchObject({ state: "complete", mixed: [], files: [{ path: "a.py" }] });
    await approveAndSend(t.chat, t.second);
    expect(await approveAndSend(t.chat, t.first, true)).toBe(BLOCKED);
    expect(viewOf(t, t.first).runChanges).toMatchObject({ files: [{ path: "a.py" }] });     // kept for review
    git.snaps.set(MOBILE_APP, snap({ "a.py": "1", "b.py": "1" }));
    t.runs.made[1].emit(finished(true, "ok"));
    await settle();
    expect(await approveAndSend(t.chat, t.first, true)).toBe(RUNNING);
    expect(t.first.runChanges).toEqual({});
    git.snaps.set(MOBILE_APP, snap({ "a.py": "1", "b.py": "1", "c.py": "1" }));
    await t.chat.stopRun(t.first.id);
    const c = viewOf(t, t.first).runChanges as { files: { path: string }[]; mixed: string[] };
    expect(c.files.map((f) => f.path)).toEqual(["c.py"]);
    expect(c.mixed[0]).toContain("already had uncommitted changes");
  });

  it("says why it can't be shown: git failing at the end, or a folder outside git, and still frees the folder", async () => {
    const git = new FakeGit();
    git.snaps.set(MOBILE_APP, snap({}));
    const t = await twoCards(new Runs(), true, { git });
    await approveAndSend(t.chat, t.first);
    git.fail = true;
    t.runs.made[0].emit(finished(true, "done"));
    await settle();
    expect(viewOf(t, t.first).runChanges).toMatchObject({ state: "unavailable", reason: expect.stringContaining("OSError") });
    expect(await approveAndSend(t.chat, t.second)).toBe(RUNNING);
    const none = await twoCards();
    await approveAndSend(none.chat, none.first);
    none.runs.made[0].emit(finished(true, "done"));
    await settle();
    expect(viewOf(none, none.first).runChanges).toMatchObject({ reason: expect.stringContaining("isn't a git worktree") });
  });

  it("names the other sessions that worked in the repository meanwhile", async () => {
    const top = `${CODE}/terminall`;
    const git = new FakeGit();
    git.snaps.set(top, snap({}, top));
    const t = await twoCards(new Runs(), false, { git });
    await approveAndSend(t.chat, t.second);
    t.world.claude.lastTs = t.world.now + 60;
    t.runs.made[0].emit(finished(true, "done"));
    await settle();
    expect((viewOf(t, t.second).runChanges as { mixed: string[] }).mixed.some((m) => m.includes("terminall-7"))).toBe(true);
  });
});

describe("a run's own sub-agents", () => {
  it("are kept on its card with their last steps, the newest ones, and saved with it", () => {
    const card = newCard("c1", "app", "Build it");
    noteSubAgent(card, { type: "subagent.step", id: "x", text: "Read a.ts" });            // one it never saw start
    expect(card.runSubs).toEqual([]);
    noteSubAgent(card, { type: "subagent", id: "t1", task: "Explore", model: "", status: "running" });
    for (let i = 1; i <= 6; i += 1) noteSubAgent(card, { type: "subagent.step", id: "t1", text: `Read f${i}.ts` });
    noteSubAgent(card, { type: "subagent", id: "t1", task: "", model: "claude-haiku-5-5", effort: "low", status: "done" });
    expect(card.runSubs).toEqual([{ id: "t1", task: "Explore", model: "claude-haiku-5-5", effort: "low", status: "done",
      steps: ["Read f3.ts", "Read f4.ts", "Read f5.ts", "Read f6.ts"], count: 6 }]);
    for (let i = 0; i < SUB_AGENTS + 2; i += 1) noteSubAgent(card, { type: "subagent", id: `s${i}`, task: `Part ${i}`, model: "", status: "running" });
    expect(card.runSubs).toHaveLength(SUB_AGENTS);
    expect(card.runSubs[0].id).toBe("s2");
    expect(cardFromJson(JSON.parse(JSON.stringify(cardToJson(card))))!.runSubs).toEqual(card.runSubs);
  });
});
