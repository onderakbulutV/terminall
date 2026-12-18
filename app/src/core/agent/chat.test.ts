import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AgentChat } from "./chat";
import { tidyRequest } from "./chatRequest";
import { approveAndSend, byProject, NO_GIT, RULES, settle, testChat } from "./chatTesting";
import { AWAITING, BLOCKED, DELIVERED, FAILED, NEEDS_INPUT, SENDING, UNCERTAIN, type Card } from "./drafts";
import { CLAUDE_SID, CODEX_SID, CODE, FakeSession, FakeWorld, FakeWriter, REQUEST } from "./fixtures";
import { ProviderError, type Provider, type RawPlan } from "./plan";

const tmp = () => mkdtempSync(join(tmpdir(), "terminall-chat-"));
const on = (calls: [string, string, string][], tty: string) => calls.filter((c) => c[1] === tty);

describe("the acceptance scenario", () => {
  it("drafts two projects' cards and sends them one at a time, each only to its own session", async () => {
    const { chat, writer } = testChat();
    expect(await chat.draft(REQUEST)).toEqual({ cards: 2, questions: [] });
    const { terminall: t, "mobile-app": p } = byProject(chat);
    expect([t.target!.sid, p.target!.sid]).toEqual([CLAUDE_SID, CODEX_SID]);
    expect(t.prompt()).toContain("command palette");
    expect(t.prompt()).not.toContain("draft search");
    expect([t.state, p.state, writer.calls]).toEqual([AWAITING, AWAITING, []]);     // nothing typed before approval
    expect(await approveAndSend(chat, t)).toBe(DELIVERED);
    expect(on(writer.calls, "ttys001")).toEqual([["type", "ttys001", t.prompt()], ["enter", "ttys001", ""]]);
    expect(on(writer.calls, "ttys002")).toEqual([]);
    expect(await approveAndSend(chat, p)).toBe(DELIVERED);
    const view = Object.fromEntries(chat.view().cards.map((c) => [c.project, c]));
    expect([view.terminall.state, view["mobile-app"].state, view["mobile-app"].target!.sid]).toEqual([DELIVERED, DELIVERED, CODEX_SID]);
  });

  it("blocks a card whose session shows a menu or closed, and leaves the other card alone", async () => {
    const { chat, writer, world } = testChat();
    await chat.draft(REQUEST);
    const { terminall: t, "mobile-app": p } = byProject(chat);
    writer.problems.set("ttys002", "A menu is open in mobile-app — answer it first.");
    expect(await approveAndSend(chat, p)).toBe(BLOCKED);
    expect(p.note).toContain("menu");
    writer.problems.clear();
    world.codex.live = false;
    expect(await approveAndSend(chat, p)).toBe(BLOCKED);
    expect(p.note).toContain("closed");
    expect(await approveAndSend(chat, t)).toBe(DELIVERED);
    expect(p.state).toBe(BLOCKED);
  });
});

describe("approval", () => {
  it("is taken back by an edit, and a second click sends once", async () => {
    const { chat, writer } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    expect(chat.approve(t.id).ok).toBe(true);
    expect(chat.approve(t.id).ok).toBe(false);                       // a second click does nothing
    expect(chat.edit(t.id, { goal: "x" })).toHaveProperty("error");  // on its way: can't edit
    t.state = AWAITING;
    t.approved = t.binding();
    expect(chat.edit(t.id, { goal: "Add a command palette (⌘K)", nope: 1 })).toEqual({ ok: true, rejected: ["nope"] });
    expect([t.approved, t.state]).toEqual(["", AWAITING]);
    t.approved = "stale";
    t.state = SENDING;
    expect(await chat.send(t)).toBe(BLOCKED);
    expect(t.note).toContain("session changed. Approve it again");
    expect(writer.calls).toEqual([]);
  });

  it("covers the exact prompt shown, with the rules line, typed as shown", async () => {
    const { chat, writer } = testChat({ rules: RULES });
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    chat.edit(t.id, { changes: ["Open it with ⌘K\nand Esc closes it", "  "], constraints: ["Keep / working"] });
    const shown = chat.view().cards.find((c) => c.id === t.id)!;
    expect(shown.prompt).toContain("(1) Open it with ⌘K and Esc closes it");
    expect(shown.prompt.endsWith(` Rules: ${RULES}`)).toBe(true);
    expect(chat.approve(t.id, false, ["something else", t.target!.sid]).why).toContain("changed since it was shown");
    const { card } = chat.approve(t.id, false, [shown.prompt, t.target!.sid]);
    await chat.send(card!);
    expect(writer.calls[0]).toEqual(["type", "ttys001", shown.prompt]);
  });

  it("needs an explicit retry for a card typed before, even after an edit", async () => {
    const { chat, writer } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    writer.typedButUnseen = true;
    expect(await approveAndSend(chat, t)).toBe(UNCERTAIN);
    expect(chat.edit(t.id, { goal: "Add a palette" })).toEqual({ ok: true, rejected: [] });
    expect(chat.approve(t.id).why).toContain("Retry");
    expect(chat.approve(t.id, true).ok).toBe(true);
  });

  it("approves only the unchanged ready cards the page showed", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    const { terminall: t, "mobile-app": p } = byProject(chat);
    const shown = new Map<string, [string, string]>([[t.id, ["an older prompt", t.target!.sid]], [p.id, [p.prompt(), p.target!.sid]]]);
    expect(chat.approveReady(shown).map((c) => c.id)).toEqual([p.id]);
    expect(t.state).toBe(AWAITING);
  });

  it("is refused for a failure, leaving the other card alone", async () => {
    const { chat, writer } = testChat();
    await chat.draft(REQUEST);
    const { terminall: t, "mobile-app": p } = byProject(chat);
    writer.failType = "its terminal has closed";
    expect(await approveAndSend(chat, t)).toBe(FAILED);
    expect(t.note).toContain("its terminal has closed");
    expect(p.state).toBe(AWAITING);
  });
});

describe("routing and review", () => {
  it("chooses between two repositories with one name by folder", async () => {
    const { chat, world } = testChat();
    world.repos.push(`${CODE}/other/terminall`);
    world.sessions.push(new FakeSession("s-2", "other-terminall", "claude", 77, "ttys005", `${CODE}/other/terminall`));
    await chat.draft("Add a command palette to Terminall");
    const card = chat.cards[0];
    expect(card.state).toBe(NEEDS_INPUT);
    expect(card.note).toContain("Several projects are called");
    expect(chat.chooseProject(card.id, `${CODE}/other/terminall`)).toEqual({ ok: true });
    expect(card.target!.sid).toBe("s-2");
    expect(chat.chooseProject(card.id, "/nowhere")).toHaveProperty("error");
  });

  it("switches the session only to one that can take the card, and keeps a typed card with its session", async () => {
    const { chat, world, writer } = testChat();
    world.sessions.push(new FakeSession("s-2", "terminall-8", "claude", 78, "ttys006", `${CODE}/terminall`));
    await chat.draft("Add a command palette to Terminall");
    const card = chat.cards[0];
    expect(card.target).toBeNull();
    expect(chat.chooseTarget(card.id, CODEX_SID)).toHaveProperty("error");
    expect(chat.chooseTarget(card.id, "s-2")).toEqual({ ok: true });
    expect(await approveAndSend(chat, card)).toBe(DELIVERED);
    expect(writer.calls.every((c) => c[1] === "ttys006")).toBe(true);
    card.state = FAILED;
    expect((chat.chooseTarget(card.id, CLAUDE_SID) as { error: string }).error).toContain("typed into terminall-8 before");
  });

  it("says what to open when no session can take the card", async () => {
    const { chat, world } = testChat();
    world.codex.live = false;
    await chat.draft("Improve draft search in Mobile-app");
    const view = chat.view().cards[0];
    expect(view.target).toBeNull();
    expect(view.sessionHint).toBe("Open a Claude Code or Codex session in mobile-app.");
    expect(view.state).toBe(NEEDS_INPUT);
  });

  it("asks for a project no open session works in", async () => {
    const { chat } = testChat();
    await chat.draft("Fix the login bug in Nowhere");
    expect(chat.requests[0].questions).toEqual(["Which project is “Fix the login bug in Nowhere” for?"]);
  });

  it("removes a card on its own once it isn't on its way, sent ones too", async () => {
    const { chat } = testChat();
    await chat.draft(REQUEST);
    const t = byProject(chat).terminall;
    await approveAndSend(chat, t);
    expect(chat.view().cards.find((c) => c.id === t.id)!.removable).toBe(true);
    expect(chat.remove(t.id)).toEqual({ ok: true, removed: 1 });
    expect(chat.cards.length).toBe(1);
  });
});

describe("requests", () => {
  it("keep their paragraphs and lists, without anything that could press keys", () => {
    expect(tidyRequest("Do this:\r\n\t- one  \n\n\n- two\x07\n")).toBe("Do this:\n    - one\n\n- two");
  });

  it("are refused when empty, over the limit, or while another drafts", async () => {
    const { chat } = testChat();
    expect(await chat.draft("  \n ")).toEqual({ error: "Write a request first." });
    expect(await chat.draft("x".repeat(4001), "r1")).toEqual({ error: "The request is 4,001 characters; the limit is 4,000. "
      + "Shorten it, or split it into two requests." });
    expect(chat.drafted.get("r1")).toEqual({ ok: false, error: expect.stringContaining("4,001") });
    chat.drafting = true;
    expect(await chat.draft("Fix it in terminall")).toEqual({ error: "Still drafting the previous request." });
  });

  it("are listed twice when sent twice, each with how it ended", async () => {
    const { chat } = testChat();
    await chat.draft("Add a command palette to Terminall", "a");
    await chat.draft("Add a command palette to Terminall", "b");
    const view = chat.view();
    expect(view.requests.map((r) => r.text)).toEqual(["Add a command palette to Terminall", "Add a command palette to Terminall"]);
    expect(view.drafted).toEqual({ a: { ok: true, error: "" }, b: { ok: true, error: "" } });
    expect(view.requests[0].time).toMatch(/^\d\d:\d\d$/);
  });

  it("say why drafting failed, a provider's error as it is, anything else by its type only", async () => {
    const refusing: Provider = { name: "x", label: "x", plan: async () => { throw new ProviderError("Claude Code isn't signed in."); } };
    const broken: Provider = { name: "x", label: "x", plan: async () => { throw new TypeError("secret detail"); } };
    expect(await testChat({ provider: refusing }).chat.draft("Fix terminall")).toEqual({ error: "Claude Code isn't signed in." });
    const { chat } = testChat({ provider: broken });
    const result = await chat.draft("Fix terminall", "r");
    expect((result as { error: string }).error).toBe("Drafting failed unexpectedly (TypeError). Your request is still in the "
      + "field: try again, or check the drafting settings in Settings › Agent.");
    expect(chat.drafting).toBe(false);
    expect(chat.requests[0].error).not.toContain("secret");
  });
});

describe("the inbox", () => {
  it("brings drafts back after a restart without their approval, and a delivered card stays delivered", async () => {
    const path = join(tmp(), "agent-inbox.json");
    const first = testChat({ inboxPath: path });
    await first.chat.draft(REQUEST);
    const { terminall: t, "mobile-app": p } = byProject(first.chat);
    await approveAndSend(first.chat, t);
    first.chat.approve(p.id);
    const again = testChat({ inboxPath: path, world: first.world });
    expect(again.chat.find(t.id)!.state).toBe(DELIVERED);
    expect(again.chat.find(p.id)!.state).toBe(AWAITING);           // approved, never typed: back for review
    expect(again.chat.find(p.id)!.approved).toBe("");
    expect(again.chat.ids.next()).toBe("card-3");
  });

  it("sets an unreadable file aside and says so", () => {
    const path = join(tmp(), "agent-inbox.json");
    writeFileSync(path, "{nope");
    const { chat } = testChat({ inboxPath: path });
    expect(chat.inbox.problems[0]).toContain("couldn't be read");
    expect(readFileSync(path + ".broken", "utf8")).toBe("{nope");
  });
});

/** A provider that answers only when the test says so. */
class WaitingProvider implements Provider {
  readonly name = "waiting";
  readonly label = "Waiting";
  asked: string[][] = [];
  private release: (plan: RawPlan) => void = () => {};
  private refuse: (e: unknown) => void = () => {};

  plan(_request: string, names: string[]): Promise<RawPlan> {
    this.asked.push(names);
    return new Promise((resolve, reject) => {
      this.release = resolve;
      this.refuse = reject;
    });
  }

  answer(plan: RawPlan): void {
    this.release(plan);
  }

  fail(e: unknown): void {
    this.refuse(e);
  }
}

const answering = (tasks: unknown[], questions: string[] = []): Provider =>
  ({ name: "x", label: "x", plan: async () => ({ tasks, questions }) });

const links = (cards: Card[]) => cards.map((c) => [c.id, c.chain, c.step, c.after]);

describe("drafting while the provider is still answering", () => {
  it("routes by the projects known when it asked, stamps the clock and rules of its answer, and goes in front of the cards there are then", async () => {
    const world = new FakeWorld();
    const provider = new WaitingProvider();
    let rules = "Old rules.";
    const chat = new AgentChat({ world, writer: new FakeWriter(world), clock: world.clock, sleep: async () => {},
      confirmWait: 2, git: NO_GIT, settled: 0, provider: async () => provider, rules: () => rules });
    const root = `${CODE}/terminall`;
    expect(chat.launchChain([{ text: "An older card" }], root, "a template")).toEqual({ cards: 1 });
    const draftingWhenSaved: boolean[] = [];
    const save = chat.save.bind(chat);
    const saves = vi.spyOn(chat, "save").mockImplementation(() => {
      draftingWhenSaved.push(chat.drafting);
      save();
    });
    const draftingWhenKept: boolean[] = [];
    const keep = chat.drafted.set.bind(chat.drafted);
    vi.spyOn(chat.drafted, "set").mockImplementation((rid, how) => {
      draftingWhenKept.push(chat.drafting);
      return keep(rid, how);
    });

    const pending = chat.draft("Improve search in mobile-app, then start new-app", "r1");
    expect([chat.drafting, chat.requests.length, chat.drafted.has("r1"), saves.mock.calls.length]).toEqual([true, 1, false, 0]);
    await settle();
    expect(provider.asked).toEqual([["mobile-app", "terminall"]]);

    // while it waits: mobile-app goes away, new-app opens, the clock and the rules change, and the cards change
    world.gone.add(`${CODE}/mobile-app`);
    world.repos.push(`${CODE}/new-app`);
    world.sessions.push(new FakeSession("s-new", "new-app", "claude", 90, "ttys009", `${CODE}/new-app`));
    world.now += 500;
    rules = "New rules.";
    expect(chat.remove("card-1")).toEqual({ ok: true, removed: 1 });
    expect(chat.launchChain([{ text: "A card launched meanwhile" }], root, "a template")).toEqual({ cards: 1 });
    expect(saves.mock.calls.length).toBe(2);
    expect(chat.drafted.has("r1")).toBe(false);

    provider.answer({ tasks: [{ project: "mobile-app", goal: "Improve search", agent: "codex" },
      { project: "new-app", goal: "Start new-app", after: 0 }], questions: ["Which screen first?"] });
    expect(await pending).toEqual({ cards: 2, questions: ["Which screen first?"] });

    const [search, start, meanwhile] = chat.cards;
    expect(chat.cards.map((c) => c.id)).toEqual(["card-3", "card-4", "card-2"]);
    expect(links(chat.cards)).toEqual([["card-3", "chain-card-3", 1, ""], ["card-4", "chain-card-3", 2, "card-3"],
      ["card-2", "", 0, ""]]);
    expect([search.root, search.target!.sid, search.state]).toEqual([`${CODE}/mobile-app`, CODEX_SID, AWAITING]);
    expect([start.root, start.target, start.state, start.note]).toEqual(["", null, NEEDS_INPUT,
      "No open project is called “new-app” — choose one."]);
    expect(start.projects.map((p) => p.name)).toEqual(["mobile-app", "terminall"]);
    expect([search.rules, start.rules, meanwhile.rules]).toEqual(["New rules.", "New rules.", "New rules."]);
    expect([search.log.at(-1)![0], start.log.at(-1)![0]]).toEqual([world.now, world.now]);
    expect(chat.requests[0]).toMatchObject({ text: "Improve search in mobile-app, then start new-app",
      questions: ["Which screen first?"], error: "" });
    expect(saves.mock.calls.length).toBe(3);                              // one save, once drafting ended
    expect(draftingWhenSaved).toEqual([true, true, false]);
    expect(draftingWhenKept).toEqual([true]);                             // how it ended is kept before drafting turns off
    expect([chat.drafting, chat.drafted.get("r1")]).toEqual([false, { ok: true, error: "" }]);
  });

  it("refuses a second request while the first is drafted, keeping how it ended under its own id", async () => {
    const provider = new WaitingProvider();
    const { chat } = testChat({ provider });
    const saves = vi.spyOn(chat, "save");
    const pending = chat.draft("Fix terminall", "first");
    expect(await chat.draft("Fix mobile-app", "second")).toEqual({ error: "Still drafting the previous request." });
    expect([chat.drafting, chat.requests.length, saves.mock.calls.length]).toEqual([true, 1, 0]);
    expect([chat.drafted.get("second"), chat.drafted.has("first")]).toEqual([
      { ok: false, error: "Still drafting the previous request." }, false]);
    await settle();
    provider.answer({ tasks: [{ project: "terminall", goal: "Fix terminall" }], questions: [] });
    expect(await pending).toEqual({ cards: 1, questions: [] });
    expect([chat.drafting, saves.mock.calls.length, chat.drafted.get("first"), chat.cards[0].id]).toEqual([
      false, 1, { ok: true, error: "" }, "card-1"]);
  });

  it.each([
    ["a provider's error", new ProviderError("The model is busy."), "The model is busy."],
    ["anything else", new RangeError("secret detail"), "Drafting failed unexpectedly (RangeError). Your request is still "
      + "in the field: try again, or check the drafting settings in Settings › Agent."],
  ])("settles %s while it waits: kept on its request, no card added, one save", async (_what, error, said) => {
    const provider = new WaitingProvider();
    const { chat } = testChat({ provider });
    const saves = vi.spyOn(chat, "save");
    const draftingWhenKept: boolean[] = [];
    const keep = chat.drafted.set.bind(chat.drafted);
    vi.spyOn(chat.drafted, "set").mockImplementation((rid, how) => {
      draftingWhenKept.push(chat.drafting);
      return keep(rid, how);
    });
    const pending = chat.draft("Fix terminall", "r3");
    await settle();
    provider.fail(error);
    expect(await pending).toEqual({ error: said });
    expect([chat.cards.length, chat.requests[0].error, chat.drafted.get("r3"), draftingWhenKept, chat.drafting,
      saves.mock.calls.length]).toEqual([0, said, { ok: false, error: said }, [true], false, 1]);
    expect(chat.ids.next()).toBe("card-1");
  });

  it("adds nothing from an answer without a usable task, and still saves once", async () => {
    const provider = new WaitingProvider();
    const { chat } = testChat({ provider });
    const saves = vi.spyOn(chat, "save");
    const pending = chat.draft("Fix terminall", "r2");
    await settle();
    provider.answer({ tasks: [{ project: "terminall" }], questions: "not a list" });
    expect(await pending).toEqual({ cards: 0, questions: [] });
    expect([chat.cards.length, saves.mock.calls.length, chat.drafted.get("r2")]).toEqual([0, 1, { ok: true, error: "" }]);
  });
});

describe("links between drafted steps", () => {
  it("from a provider: 'after' is a position among the kept tasks; shared ones form one chain, anything else is no step", async () => {
    const { chat } = testChat({ provider: answering([
      { project: "terminall", goal: "A", agent: "claude" },
      { project: "mobile-app", goal: "B", after: 0, agent: "codex" },
      { project: "terminall", goal: "C", after: 0, agent: "bot" },     // the same earlier step as B
      { project: "terminall", goal: "D", after: 3 },                   // itself
      { project: "terminall", goal: "E", after: 9 },                   // past the end
      { project: "terminall", goal: "F", after: -1 },
      { project: "terminall", goal: "G", after: "1" },
      { project: "terminall", goal: "H", after: 1.5 },
      { project: "terminall", goal: "" },                              // dropped
      { project: "terminall", goal: "I", after: 8 },                   // the dropped one
      { project: "terminall", goal: "J", after: 2 },                   // after C
    ]) });
    await chat.draft("Fix it");
    expect(chat.cards.map((c) => c.goal)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]);
    expect(chat.cards.slice(0, 4).map((c) => c.agent)).toEqual(["claude", "codex", "", ""]);
    expect(links(chat.cards)).toEqual([
      ["card-1", "chain-card-1", 1, ""], ["card-2", "chain-card-1", 2, "card-1"], ["card-3", "chain-card-1", 2, "card-1"],
      ["card-4", "", 0, ""], ["card-5", "", 0, ""], ["card-6", "", 0, ""], ["card-7", "", 0, ""], ["card-8", "", 0, ""],
      ["card-9", "", 0, ""], ["card-10", "chain-card-1", 3, "card-3"],
    ]);
  });

  it("from a template: 'after' is a position among the steps that are objects, saved as the earlier card's id", () => {
    const inboxPath = join(tmp(), "agent-inbox.json");
    const { chat } = testChat({ inboxPath, rules: RULES });
    const saves = vi.spyOn(chat, "save");
    const root = `${CODE}/terminall`;
    expect(chat.launchChain([{ text: "A", agent: "codex" }], "/nowhere", "t")).toEqual({
      error: "That project isn't open any more — choose another." });
    expect(saves).not.toHaveBeenCalled();
    expect(chat.launchChain([
      { text: "A", agent: "claude" },
      { text: "B", after: 0, agent: "codex" },
      { text: "C", after: 0 },                                         // the same earlier step as B
      { text: "D", after: 3 },                                         // itself
      { text: "E", after: -1 },
      { text: "F", after: "0" },
      { text: "G", after: 0.5 },
      "not a step",
      { text: "H", after: 6 },                                         // G: the string isn't counted
      { text: 7, after: 1 },
    ], root, "a template")).toEqual({ cards: 9 });
    expect(saves).toHaveBeenCalledTimes(1);
    expect(chat.cards.map((c) => [c.goal, c.agent, c.source, c.rules, c.root])).toEqual(
      ["A", "B", "C", "D", "E", "F", "G", "H", ""].map((g, i) => [g, ["claude", "codex"][i] ?? "", "a template", RULES, root]));
    expect(links(chat.cards)).toEqual([
      ["card-1", "chain-card-1", 1, ""], ["card-2", "chain-card-1", 2, "card-1"], ["card-3", "chain-card-1", 2, "card-1"],
      ["card-4", "", 0, ""], ["card-5", "", 0, ""], ["card-6", "", 0, ""], ["card-7", "chain-card-7", 1, ""],
      ["card-8", "chain-card-7", 2, "card-7"], ["card-9", "chain-card-1", 3, "card-2"],
    ]);
    const saved = JSON.parse(readFileSync(inboxPath, "utf8")) as { cards: { id: string; after: string }[] };
    expect(saved.cards.map((c) => [c.id, c.after])).toEqual(chat.cards.map((c) => [c.id, c.after]));
    expect(saved.cards[1].after).toBe("card-1");
  });

  it("from a template: placed in the project chosen by its folder, where a provider's card would ask which one", async () => {
    const { chat, world } = testChat({ provider: answering([{ project: "terminall", goal: "Drafted" }]) });
    world.repos.push(`${CODE}/other/terminall`);
    world.sessions.push(new FakeSession("s-2", "other-terminall", "claude", 77, "ttys005", `${CODE}/other/terminall`));
    expect(chat.launchChain([{ text: "Launched", agent: "any" }], `${CODE}/other/terminall`, "t")).toEqual({ cards: 1 });
    await chat.draft("Fix terminall");
    const [drafted, launched] = chat.cards;
    expect([launched.root, launched.target!.sid, launched.agent, launched.state]).toEqual([`${CODE}/other/terminall`, "s-2", "", AWAITING]);
    expect([drafted.root, drafted.target, drafted.note]).toEqual(["", null, "Several projects are called “terminall” — choose one."]);
  });
});
