import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ClaudeSessions, claudeFolders } from "./claude/sessions";
import { Dashboard } from "./dashboard";
import { dashboardView } from "./dashboardView";
import { readTail } from "./files";
import { GitRoots } from "./git/root";
import { DEFAULT_SETTINGS } from "./settings";
import type { ProcessInfo } from "./system/processes";
import { assistant, HOME, tempDir, user, writeLines } from "./testing/fixtures";
import { flowEntries } from "./timeline/flowEntries";

const now = Date.now() / 1000;
let claudeDir: string;
let running: Map<number, ProcessInfo>;

function record(pid: number, sid: string, status: string, extra: object = {}) {
  writeFileSync(join(claudeDir, "sessions", `${pid}.json`), JSON.stringify({
    pid, sessionId: sid, cwd: "/tmp/proj", name: "demo", status, version: "2.1.346",
    startedAt: (now - 60) * 1000, statusUpdatedAt: now * 1000, ...extra }));
}

function transcript(sid: string, lines: string[], project = "-tmp-proj") {
  const dir = join(claudeDir, "projects", project);
  mkdirSync(dir, { recursive: true });
  return writeLines(dir, `${sid}.jsonl`, lines);
}

function makeDashboard() {
  const claude = new ClaudeSessions(claudeFolders(claudeDir), {
    read: readTail, processes: (pids) => new Map(pids.filter((p) => running.has(p)).map((p) => [p, running.get(p)!])),
    home: HOME, settings: DEFAULT_SETTINGS,
  });
  return new Dashboard(claude, DEFAULT_SETTINGS);
}

beforeEach(() => {
  claudeDir = tempDir();
  mkdirSync(join(claudeDir, "sessions"));
  mkdirSync(join(claudeDir, "projects"));
  running = new Map([[4242, { tty: "ttys001", command: "claude" }]]);
});

describe("ClaudeSessions and Dashboard", () => {
  it("lets go of a transcript once no session shows it (closed, and older than the history window)", () => {
    record(4242, "s-1", "busy");
    const path = transcript("s-1", [user(now - 30, "fix it")]);
    const claude = new ClaudeSessions(claudeFolders(claudeDir), {
      read: readTail, processes: (pids) => new Map(pids.filter((p) => running.has(p)).map((p) => [p, running.get(p)!])),
      home: HOME, settings: DEFAULT_SETTINGS,
    });
    const kept = () => (claude as unknown as { transcripts: Map<string, unknown> }).transcripts.size;
    claude.scan(now);
    expect(kept()).toBe(1);
    rmSync(join(claudeDir, "sessions", "4242.json"));
    claude.scan(now);
    expect(kept()).toBe(1);                                   // closed, but still within the history window
    const old = now - DEFAULT_SETTINGS.historyHours * 3600 - 60;
    utimesSync(path, old, old);
    claude.rescan();
    expect(claude.scan(now).sessions).toEqual([]);
    expect(kept()).toBe(0);
  });

  it("shows an open session from its record and transcript", () => {
    record(4242, "s-1", "busy");
    transcript("s-1", [
      user(now - 30, "fix it"),
      assistant(now - 20, "m1", [{ type: "tool_use", id: "t", name: "Bash", input: { description: "Run tests" } }]),
    ]);
    const d = makeDashboard();
    d.refresh(now);
    const [s] = d.sessions;
    expect(s).toMatchObject({ sid: "s-1", name: "demo", live: true, tty: "ttys001", status: "busy" });
    expect(s.activity(now)).toEqual({ status: "working", doing: "Bash: Run tests" });
    expect(d.usageWindow).not.toBeNull();
  });

  it("leaves out a background process Claude Code keeps ready, and marks a background job as one", () => {
    running.set(5000, { tty: "??", command: "claude bg-spare" });
    running.set(5001, { tty: "??", command: "claude bg-spare" });
    record(4242, "s-1", "idle");
    record(5000, "spare-1", "idle", { kind: "bg", name: "spare-1" });                // no job yet: no conversation
    record(5001, "job-1", "busy", { kind: "bg" });                                   // a job, named after its session
    transcript("s-1", [user(now - 30, "fix it")]);
    transcript("job-1", [user(now - 30, "fix it"), user(now - 5, "and the docs")]);
    const d = makeDashboard();
    d.refresh(now);
    expect(d.sessions.map((s) => [s.sid, s.background])).toEqual([["s-1", false], ["job-1", true]]);
  });

  it("takes a session whose process is gone, or isn't Claude, as closed", () => {
    record(4242, "s-1", "busy");
    record(5000, "s-2", "idle");
    running.set(5000, { tty: "ttys002", command: "vim" });       // the pid was reused by another program
    transcript("s-1", [assistant(now - 20, "m1", [{ type: "text", text: "hi" }])]);
    running.delete(4242);
    const d = makeDashboard();
    d.refresh(now);
    expect(d.sessions.find((s) => s.sid === "s-1")).toMatchObject({ live: false, tty: "-", status: "" });
    expect(d.sessions.find((s) => s.sid === "s-2")).toMatchObject({ live: false, tty: "-" });   // its record still lists it
  });

  it("lists closed sessions from recent transcripts, with their subagents", () => {
    const path = transcript("old", [assistant(now - 600, "m1", [{ type: "text", text: "done" }], "end_turn")]);
    const agents = join(path.replace(/\.jsonl$/, ""), "subagents");
    mkdirSync(agents, { recursive: true });
    writeLines(agents, "a1.jsonl", [assistant(now - 590, "a1", [{ type: "text", text: "sub" }], "end_turn")]);
    writeFileSync(join(agents, "a1.meta.json"), JSON.stringify({ description: " Look around " }));
    const d = makeDashboard();
    d.refresh(now);
    const [s] = d.sessions;
    expect(s).toMatchObject({ sid: "old", live: false, name: "proj" });
    expect(s.agents.map((a) => a.desc)).toEqual(["Look around"]);
    expect(s.totals().output).toBe(200);
  });

  it("notes opening, starting, finishing and closing in the feed", () => {
    const d = makeDashboard();
    d.refresh(now);
    record(4242, "s-1", "idle");
    d.refresh(now + 1);
    record(4242, "s-1", "busy", { statusUpdatedAt: (now + 2) * 1000 });
    d.refresh(now + 2);
    record(4242, "s-1", "idle", { statusUpdatedAt: (now + 70) * 1000 });
    d.refresh(now + 70);
    rmSync(join(claudeDir, "sessions", "4242.json"));
    d.refresh(now + 80);
    expect(d.feed.events.map((e) => e.text)).toEqual(["session opened", "started working", "finished · 1m 8s", "closed"]);
  });

  it("warns about a file format problem only once it lasts", () => {
    writeFileSync(join(claudeDir, "sessions", "1.json"), JSON.stringify({ status: "busy", version: "9.0.0" }));
    const d = makeDashboard();
    d.refresh(now);
    expect(d.formatIssues).toEqual([]);
    d.refresh(now + 61);
    expect(d.formatIssues).toEqual(["1 session file without a session id or pid"]);
  });

  it("draws rows working first, with the window's cost and the project's name", () => {
    record(4242, "s-1", "idle");
    transcript("s-1", [assistant(now - 20, "m1", [{ type: "text", text: "hi" }], "end_turn")]);
    transcript("s-2", [assistant(now - 10, "m2", [{ type: "text", text: "bye" }], "end_turn")]);
    const d = makeDashboard();
    d.refresh(now);
    const view = dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now, { includeClosed: true, feedFor: null });
    expect(view.sessions.map((r) => [r.sid, r.status])).toEqual([["s-1", "idle"], ["s-2", "closed"]]);
    expect(view.sessions[0].project).toBe("proj");
    expect(view.sessions[0].costWindow).toBeGreaterThan(0);
    expect(view.usage).toMatchObject({ open: 1, working: 0, warning: "" });
    expect(view.usage.todayOutput).toBe(200);
    expect(view.projects).toEqual([{ name: "proj", path: "/tmp/proj" }]);
    expect(view.details).toBeNull();
    const chosen = dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now,
      { includeClosed: true, feedFor: "s-1", feedAll: false });
    expect(chosen.details).toMatchObject({ sid: "s-1", name: "demo", status: "idle", model: "claude-opus-5-5",
      lastReply: { text: "hi" }, total: { output: 100 } });
    expect(chosen.feed.every((l) => l.sid === "s-1")).toBe(true);
    const open = dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now, { includeClosed: false, feedFor: null });
    expect(open.sessions.map((r) => r.sid)).toEqual(["s-1"]);
  });
});

describe("the live feed", () => {
  it("shows every session's lines, or only the selected one's with feedAll false", () => {
    record(4242, "s-1", "idle");
    record(4343, "s-2", "idle");
    running.set(4343, { tty: "ttys002", command: "claude" });
    transcript("s-1", [user(now - 30, "first question")]);
    transcript("s-2", [user(now - 20, "second question")]);
    const d = makeDashboard();
    d.refresh(now);
    const view = (feedAll?: boolean) => dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now,
      { includeClosed: true, feedFor: "s-1", feedAll });
    expect(new Set(view().feed.map((l) => l.sid))).toEqual(new Set(["s-1", "s-2"]));
    expect(view().feedAll).toBe(true);
    expect(view(false).feed.map((l) => l.sid)).toEqual(["s-1"]);
    expect(view(false).feedAll).toBe(false);
    const none = dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now, { includeClosed: true, feedFor: null, feedAll: false });
    expect(none.feed).toEqual([]);                    // only the selected row's, and no row is selected
  });

  it("has a line for what terminALL typed, submitted and answered, which the timeline shows too", () => {
    record(4242, "s-1", "idle");
    transcript("s-1", [user(now - 30, "first question")]);
    const d = makeDashboard();
    d.refresh(now);
    d.addFlow(now - 3, "s-1", "old name", "dash", "fix the tests\nand push");
    d.addFlow(now - 2, "s-1", "old name", "enter", "");
    d.addFlow(now - 1, "gone", "a closed one", "answer", "1. Yes");
    const feed = dashboardView(d, new GitRoots(HOME), DEFAULT_SETTINGS.feedWindow, now, { includeClosed: true, feedFor: null }).feed;
    const own = feed.filter((l) => ["dash", "enter", "answer"].includes(l.kind));
    expect(own.map((l) => [l.kind, l.name, l.text])).toEqual([
      ["answer", "a closed one", "1. Yes"], ["enter", "demo", ""], ["dash", "demo", "fix the tests and push"]]);
    expect(own[2].color).toBe(d.sessions[0].color);
    const titles = flowEntries(d.feed.events, null, 0, new Map(), null).map((e) => e.title);
    expect(titles).toEqual(expect.arrayContaining(["terminALL typed: “fix the tests and push”", "terminALL submitted",
      "terminALL answered: “1. Yes”"]));
  });
});

describe("General Agent Chat's own sessions", () => {
  it("leaves out a draft in progress (a session in the drafts folder)", () => {
    record(4242, "s-1", "busy");
    record(5000, "draft", "busy", { cwd: "/tmp/terminall-agent-drafts/x" });
    running.set(5000, { tty: "??", command: "claude" });
    const d = makeDashboard();
    d.hide = (cwd) => cwd.startsWith("/tmp/terminall-agent-drafts");
    d.refresh(now);
    expect(d.sessions.map((s) => s.sid)).toEqual(["s-1"]);
  });

  it("reads a record a prompt just started on the refresh after a rescan", () => {
    record(4242, "s-1", "idle");
    const d = makeDashboard();
    const prompts = () => (d.sessions[0].main?.turns ?? []).map((t) => t.text);
    d.refresh(now);
    expect(prompts()).toEqual([]);
    transcript("s-1", [user(now, "the card's prompt")]);
    d.rescan();
    d.refresh(now + 2);
    expect(prompts()).toEqual(["the card's prompt"]);
  });
});
