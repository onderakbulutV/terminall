import { beforeEach, describe, expect, it } from "vitest";
import { AWAITING, CardIds, NEEDS_INPUT, newCard } from "./drafts";
import { byProject, CLAUDE_SID, CODE, CODEX_SID, draft, FakeSession, FakeWorld } from "./fixtures";
import { isAgentScratch, projects, refreshChoices, route } from "./routing";

let world: FakeWorld;
let ids: CardIds;

beforeEach(() => {
  world = new FakeWorld();
  ids = new CardIds();
});

const claude2 = (cwd = `${CODE}/terminall`) => new FakeSession("22222222-2222-4222-8222-222222222222", "terminall-8", "claude", 4343, "ttys003", cwd);

describe("projects", () => {
  it("are the repositories the sessions and terminals work in, sorted by name", () => {
    world.folders = [`${CODE}/terminall/src`, "/Users/test/notes/"];
    const known = projects(world, ["claude"]);
    expect(known.map((p) => [p.name, p.root])).toEqual([["mobile-app", `${CODE}/mobile-app`], ["notes", "/Users/test/notes"],
      ["terminall", `${CODE}/terminall`]]);
    expect(known[2].sessions.map((t) => [t.sid, t.agent, t.linked])).toEqual([[CLAUDE_SID, "claude", true]]);
    expect(known[0].background.map((t) => t.sid)).toEqual(["background:claude"]);
  });

  it("leave out folders that no longer exist, and sessions that can't take a card", () => {
    world.gone.add(`${CODE}/mobile-app`);
    world.claude.tty = "-";
    const known = projects(world);
    expect(known.map((p) => p.name)).toEqual(["terminall"]);
    expect(known[0].sessions).toEqual([]);
  });

  it("leave out Claude Code's own scratch folders", () => {
    world.folders = ["/private/tmp/claude-501/-Users-test-code/91b7d2e1/scratchpad/wt", "/var/folders/xy/T/claude-501/job", "/tmp/claude-notes"];
    expect(projects(world).map((p) => p.name)).toEqual(["claude-notes", "mobile-app", "terminall"]);
    expect(isAgentScratch("/private/tmp/claude-501")).toBe(true);
    expect(isAgentScratch(`${CODE}/claude-501-ideas`)).toBe(false);
  });
});

describe("routing a card", () => {
  it("gives each project's card its only session", async () => {
    const cards = byProject(await draft(world, ids));
    const t = cards.terminall, p = cards["mobile-app"];
    expect([t.target?.sid, t.target?.agent, p.target?.sid, p.target?.agent]).toEqual([CLAUDE_SID, "claude", CODEX_SID, "codex"]);
    expect(t.prompt()).toContain("command palette");
    expect(t.prompt()).not.toContain("draft search");
    expect([t.state, p.state]).toEqual([AWAITING, AWAITING]);
  });

  it("asks when no open project has the name", () => {
    const card = newCard(ids.next(), "Nowhere", "Fix the login bug");
    route(card, projects(world), world.now);
    expect([card.state, card.note]).toEqual([NEEDS_INPUT, "No open project is called “Nowhere” — choose one."]);
    expect(card.projects.map((p) => p.name)).toEqual(["mobile-app", "terminall"]);
  });

  it("lets the user choose between two repositories with one name", () => {
    world.repos.push("/Users/test/old/terminall");
    world.folders = ["/Users/test/old/terminall"];
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world), world.now);
    expect(card.note).toBe("Several projects are called “terminall” — choose one.");
    expect(card.projects).toHaveLength(2);
  });

  it("says what to open when the project has no session", async () => {
    world.codex.live = false;
    const p = byProject(await draft(world, ids))["mobile-app"];
    expect(p.state).toBe(NEEDS_INPUT);
    expect(p.note).toBe(`No Claude Code or Codex session is open in mobile-app. Open one (/create claude-session ${CODE}/mobile-app, `
      + "or start codex there), then choose it.");
  });

  it("offers an installed Grok in the background, and only when it is installed", () => {
    world.claude.live = false;
    const known = projects(world, ["claude", "codex", "grok"]);
    expect(known[0].background.map((t) => [t.sid, t.agent])).toEqual([["background:claude", "claude"],
      ["background:codex", "codex"], ["background:grok", "grok"]]);
    const grok = newCard(ids.next(), "terminall", "Review it");
    grok.agent = "grok";
    route(grok, known, world.now);
    expect(grok.target?.sid).toBe("background:grok");
    expect(grok.choices.map((t) => t.sid)).toEqual(["background:grok"]);
    expect(grok.state).toBe(AWAITING);
    const any = newCard(ids.next(), "terminall", "Fix it");
    route(any, known, world.now);
    expect(any.target?.sid).toBe("background:claude");
    const missing = newCard(ids.next(), "terminall", "Review it");
    missing.agent = "grok";
    route(missing, projects(world, ["claude", "codex"]), world.now);
    expect([missing.target, missing.choices, missing.state]).toEqual([null, [], NEEDS_INPUT]);
    expect(missing.note).toBe("Grok isn't installed. Install it, sign in once in Settings › Providers, then retry.");
  });

  it("leaves several sessions to the user, and offers a background run beside them", () => {
    world.sessions.push(claude2());
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world, ["claude"]), world.now);
    expect(card.target).toBeNull();
    expect(card.note).toBe("2 Claude Code or Codex sessions are open in terminall — choose one.");
    expect(card.choices.map((t) => t.sid)).toEqual([CLAUDE_SID, claude2().sid, "background:claude"]);
  });

  it("picks a background run when no session is open", () => {
    world.claude.live = false;
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world, ["claude", "codex"]), world.now);
    expect(card.target?.sid).toBe("background:claude");
    expect(card.state).toBe(AWAITING);
  });

  it("passes over a session outside terminALL for a background run, and doesn't offer it", () => {
    world.outside.add(world.claude.tty);
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world, ["claude"]), world.now);
    expect([card.target?.sid, card.state]).toEqual(["background:claude", AWAITING]);
    expect(card.choices.map((t) => t.sid)).toEqual(["background:claude"]);
  });

  it("picks the one session open in terminALL beside another outside it", () => {
    world.sessions.push(claude2());
    world.outside.add(claude2().tty);
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world), world.now);
    expect(card.target?.sid).toBe(CLAUDE_SID);
  });

  it("says how to bring in a session outside terminALL when nothing else can take the card", () => {
    world.outside.add(world.claude.tty);
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world), world.now);
    expect([card.target, card.choices, card.state]).toEqual([null, [], NEEDS_INPUT]);
    expect(card.note).toBe("terminall-7 runs outside terminALL. Right-click it in the sidebar and choose Continue in terminALL.");
  });

  it("offers a session in a parent folder, never chooses it", () => {
    world.claude.live = false;
    world.sessions.push(claude2("/Users/test/code"));
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world), world.now);
    expect(card.target).toBeNull();
    expect(card.choices.map((t) => t.sid)).toEqual([claude2().sid]);
    expect(card.note).toContain("A session working in a folder above it can take it");
  });

  it("goes only to the agent the request named", () => {
    const card = newCard(ids.next(), "mobile-app", "Fix it");
    card.agent = "claude";
    route(card, projects(world), world.now);
    expect(card.target).toBeNull();
    expect(card.note).toBe("Claude Code isn't installed. Install it in Settings › Providers.");
  });
});

describe("refreshing a card's sessions", () => {
  it("holds a card whose session now runs outside terminALL, until it is back", async () => {
    const t = byProject(await draft(world, ids)).terminall;
    world.outside.add(world.claude.tty);
    refreshChoices(t, projects(world), world.now);
    expect([t.target?.sid, t.state]).toEqual([CLAUDE_SID, NEEDS_INPUT]);
    expect(t.targetLost).toContain("runs outside terminALL");
    world.outside.clear();
    refreshChoices(t, projects(world), world.now);
    expect([t.targetLost, t.state]).toEqual(["", AWAITING]);
  });

  it("keeps the current choice when another session opens", async () => {
    const t = byProject(await draft(world, ids)).terminall;
    world.sessions.push(claude2());
    refreshChoices(t, projects(world), world.now);
    expect(t.target?.sid).toBe(CLAUDE_SID);
    expect(t.choices).toHaveLength(2);
  });

  it("gives a card that never had a session the only one that opens", async () => {
    world.codex.live = false;
    const p = byProject(await draft(world, ids))["mobile-app"];
    world.codex.live = true;
    refreshChoices(p, projects(world), world.now);
    expect([p.target?.sid, p.state]).toEqual([CODEX_SID, AWAITING]);
  });

  it("marks a chosen session that closed as unavailable and never replaces it", async () => {
    const t = byProject(await draft(world, ids)).terminall;
    t.approved = t.binding();
    world.claude.live = false;
    world.sessions.push(claude2());
    refreshChoices(t, projects(world), world.now);
    expect([t.target?.sid, t.approved, t.state]).toEqual([CLAUDE_SID, "", NEEDS_INPUT]);
    expect(t.note).toBe("terminall-7 has closed — choose another session.");
    world.claude.live = true;                         // it comes back: available again
    refreshChoices(t, projects(world), world.now);
    expect([t.targetLost, t.state]).toEqual(["", AWAITING]);
  });

  it("asks again for a restarted session with the same id", async () => {
    const t = byProject(await draft(world, ids)).terminall;
    world.claude.pid = 9999;
    refreshChoices(t, projects(world), world.now);
    expect(t.note).toMatch(/^terminall-7 is no longer the session this card was set to/);
  });

  it("keeps a typed card with its session, without checking it again", async () => {
    const t = byProject(await draft(world, ids)).terminall;
    t.sentText = t.prompt();
    t.state = "delivery uncertain";
    world.claude.live = false;
    refreshChoices(t, projects(world), world.now);
    expect([t.target?.sid, t.state]).toEqual([CLAUDE_SID, "delivery uncertain"]);
    expect(t.targetLost).toContain("has closed");
  });

  it("keeps a chosen parent folder session when one opens in the project", () => {
    world.claude.live = false;
    const parent = claude2("/Users/test/code");
    world.sessions.push(parent);
    const card = newCard(ids.next(), "terminall", "Fix it");
    route(card, projects(world), world.now);
    card.target = card.choices[0];
    world.claude.live = true;
    refreshChoices(card, projects(world), world.now);
    expect(card.target?.sid).toBe(parent.sid);
    expect(card.choices.map((t) => t.sid)).toEqual([CLAUDE_SID, parent.sid]);
  });
});
