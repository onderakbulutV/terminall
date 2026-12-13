import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dashboardOn } from "../dashboardOn";
import { dashboardView } from "../dashboardView";
import { GitRoots } from "../git/root";
import { SessionQuestions } from "../questions/watch";
import { terminalsByTty } from "../terminalLinks";
import { RecentWork } from "../recent/recentWork";
import { DEFAULT_SETTINGS } from "../settings";
import { CODEX_FINISHES_AFTER } from "./codexThread";
import { demoSources } from "./sources";
import { isDemo } from "./switch";
import { buildDemoWorld, removeDemoWorld, removeStaleWorlds, type DemoWorld } from "./world";

const now = Date.now() / 1000;
let world: DemoWorld | null = null;

afterEach(() => {
  if (world) removeDemoWorld(world);
  world = null;
});

/** The dashboard over a new demo world, built as the dashboard's thread builds it. */
function demo() {
  world = buildDemoWorld(tmpdir(), now);
  const sources = demoSources(world, () => new Map(), () => now);
  const settings = { ...DEFAULT_SETTINGS };
  const dashboard = dashboardOn(sources, settings, sources.screen);
  const git = new GitRoots(sources.home);
  const questions = new SessionQuestions();
  const recent = new RecentWork(git, () => settings.historyHours);
  const refresh = (at: number) => {
    sources.tick(at);
    dashboard.refresh(at);
    questions.refresh(dashboard.sessions, sources.screen);
    recent.refresh(dashboard.sessions, at);
    return dashboardView(dashboard, git, settings.feedWindow, at, { includeClosed: false, feedFor: null }, new Map(), () => [],
      { recent, questions });
  };
  return { world, dashboard, refresh };
}

describe("demo mode", () => {
  it("shows the made-up sessions, working, waiting and idle, in the demo's projects", () => {
    const { world, refresh } = demo();
    const state = refresh(now);
    expect(state.sessions.map((s) => [s.agent, s.name, s.status])).toEqual([
      ["claude", "api-refactor", "working"], ["codex", "csv-export-for-orders", "working"],
      ["claude", "docs-site", "input?"], ["claude", "mobile-app", "idle"]]);
    expect(state.sessions.map((s) => s.project)).toEqual(["acme-api", "acme-api", "docs-site", "mobile-app"]);
    expect(state.projects.map((p) => p.path)).toEqual(
      expect.arrayContaining(["acme-api", "docs-site", "mobile-app"].map((p) => join(world.projects, p))));
    expect(state.home).toBe(world.home);
    // no demo session runs in one of the app's terminals, so nothing can be typed into it
    expect(state.sessions.every((s) => s.terminal === null)).toBe(true);
  });

  it("has costs, Codex's limits, a feed and the question on the docs-site screen", () => {
    const { dashboard, refresh } = demo();
    const state = refresh(now);
    expect(state.sessions.filter((s) => s.agent === "claude").every((s) => s.cost > 0)).toBe(true);
    expect(state.usage.todayCost).toBeGreaterThan(0);
    expect(dashboard.codexLimits?.primary?.usedPercent).toBe(18);
    expect(state.feed.some((l) => l.name === "api-refactor" && l.tool === "Bash" && l.running)).toBe(true);
    expect(state.sessions.find((s) => s.name === "docs-site")?.doing).toContain("Deploy a preview of the docs site");
  });

  it("counts the sessions that need attention: docs-site waits for an answer", () => {
    const { refresh } = demo();
    const state = refresh(now);
    expect(state.attention).toBe(1);
    expect(state.sessions.filter((s) => s.attention).map((s) => s.name)).toEqual(["docs-site"]);
  });

  it("reads the docs-site question from its screen", () => {
    const { dashboard, world } = demo();
    const sources = demoSources(world, () => new Map(), () => now);
    dashboard.refresh(now);
    const questions = new SessionQuestions();
    questions.refresh(dashboard.sessions, sources.screen);
    const docs = dashboard.sessions.find((s) => s.name === "docs-site");
    expect(questions.find(docs)?.rows.length).toBe(3);
    expect(questions.find(dashboard.sessions.find((s) => s.agent === "codex"))).toBeNull();
  });

  it("has five commits in its own repositories, one of them not pushed", () => {
    const { refresh } = demo();
    const state = refresh(now);
    expect(state.commits.map((c) => c.subject)).toEqual([
      "Add rate limiting to the public API.", "Rewrite the getting-started guide for the new CLI.",
      "Fix the crash when the order list is empty.", "Bump the database driver to 4.2.", "Add a page about webhooks."]);
    expect(state.commits.map((c) => [c.repo, c.claude])).toEqual([["acme-api", true], ["docs-site", true],
      ["mobile-app", true], ["acme-api", false], ["docs-site", false]]);
    expect(state.commits.filter((c) => c.unpushed).map((c) => c.subject)).toEqual(["Add rate limiting to the public API."]);
  });

  it("lets the Codex session finish its run after a while, and raises no format warning", () => {
    const { dashboard, world, refresh } = demo();
    refresh(now);
    const later = now + CODEX_FINISHES_AFTER + 61;
    const state = refresh(later);
    expect(state.sessions.find((s) => s.agent === "codex")?.status).toBe("idle");
    expect(readFileSync(world.rollout, "utf8")).toContain("All 112 tests pass.");
    expect(dashboard.formatIssues).toEqual([]);
  });

  it("never links a demo session to one of the app's real terminals", () => {
    world = buildDemoWorld(tmpdir(), now);
    const shells = new Map([[700, { tty: "ttys002", command: "zsh" }], [701, { tty: "ttys009", command: "zsh" }]]);
    const sources = demoSources(world, (pids) => new Map(pids.flatMap((p) => (shells.has(p) ? [[p, shells.get(p)!]] : []))));
    const terminals = terminalsByTty([{ id: "a", pid: 700 }, { id: "b", pid: 701 }], sources.processes);
    expect([...terminals]).toEqual([["ttys009", "b"]]);
  });

  it("removes its folder", () => {
    const { world } = demo();
    expect(existsSync(join(world.claudeDir, "sessions", "51001.json"))).toBe(true);
    removeDemoWorld(world);
    expect(existsSync(world.home)).toBe(false);
  });

  it("removes the folders of demos whose app no longer runs", () => {
    const parent = mkdtempSync(join(tmpdir(), "terminall-test-"));
    const gone = buildDemoWorld(parent, now, 111);
    const alive = buildDemoWorld(parent, now, 222);
    removeStaleWorlds(parent, (pid) => pid === 222);
    expect([existsSync(gone.home), existsSync(alive.home)]).toEqual([false, true]);
    removeDemoWorld(alive);
  });

  it("starts with --demo or TERMINALL_DEMO=1", () => {
    expect(isDemo(["electron", ".", "--demo"], {})).toBe(true);
    expect(isDemo([], { TERMINALL_DEMO: "1" })).toBe(true);
    expect(isDemo(["electron", "."], { TERMINALL_DEMO: "0" })).toBe(false);
  });
});
