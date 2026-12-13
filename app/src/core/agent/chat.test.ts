import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tidyRequest } from "./chatRequest";
import { approveAndSend, byProject, RULES, testChat } from "./chatTesting";
import { AWAITING, BLOCKED, DELIVERED, FAILED, NEEDS_INPUT, SENDING, UNCERTAIN } from "./drafts";
import { CLAUDE_SID, CODEX_SID, CODE, FakeSession, REQUEST } from "./fixtures";
import { ProviderError, type Provider } from "./plan";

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
    const refusing: Provider = { name: "x", label: "x", plan: async () => { throw new ProviderError("The API key was refused."); } };
    const broken: Provider = { name: "x", label: "x", plan: async () => { throw new TypeError("secret detail"); } };
    expect(await testChat({ provider: refusing }).chat.draft("Fix terminall")).toEqual({ error: "The API key was refused." });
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
