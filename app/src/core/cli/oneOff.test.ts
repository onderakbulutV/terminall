import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildDemoWorld, removeDemoWorld, type DemoWorld } from "../demo/world";
import { demoSources } from "../demo/sources";
import { dayBounds } from "../report/period";
import type { Sources } from "../sources";
import { assistant, tempDir, user, writeLines } from "../testing/fixtures";
import { pendingCards, runOneOff, type OneOffDeps } from "./oneOff";

const now = Date.now() / 1000;
const [dayStart] = dayBounds("today", now);
const during = dayStart + (now - dayStart) / 2;      // a moment of today that has passed

/** A home folder with one closed Claude Code session in /tmp/proj that worked today. */
function home(): Sources {
  const root = tempDir();
  const projects = join(root, ".claude", "projects", "-tmp-proj");
  mkdirSync(projects, { recursive: true });
  mkdirSync(join(root, ".claude", "sessions"), { recursive: true });
  writeLines(projects, "s-1.jsonl", [
    user(during, "add a health check endpoint"),
    assistant(during + 30, "m1", [{ type: "text", text: "Added it." }], "end_turn"),
  ]);
  return { home: root, claudeDir: join(root, ".claude"), codexHome: join(root, ".codex"), grokHome: join(root, ".grok"),
    processes: () => new Map(), ttyProcesses: () => new Map(), workingDirs: () => new Map(),
    screen: () => undefined, tick: () => {} };
}

const deps = (sources: Sources, more: Partial<OneOffDeps> = {}): OneOffDeps =>
  ({ sources, inboxPath: null, now, commits: () => [], ...more });

let world: DemoWorld | null = null;
afterEach(() => {
  if (world) removeDemoWorld(world);
  world = null;
});

describe("--report", () => {
  it("prints the day's work as Markdown", () => {
    const commits = () => [{ hash: "abc1234ffff", ts: during + 60, subject: "Add a health check.", claude: true }];
    const printed = runOneOff({ kind: "report", day: "today", project: null }, deps(home(), { commits }));
    expect(printed.code).toBe(0);
    expect(printed.out).toMatch(/^# terminALL report — /);
    expect(printed.out).toContain("add a health check endpoint");
    expect(printed.out.endsWith("\n")).toBe(true);
  });

  it("refuses a day that isn't a date, or hasn't started", () => {
    const sources = home();
    expect(runOneOff({ kind: "report", day: "yesterday", project: null }, deps(sources))).toEqual({
      out: "terminall: --report takes 'today' or a date like 2026-11-18, not 'yesterday'\n", err: "", code: 2 });
    const next = new Date(now * 1000 + 3 * 86400 * 1000);
    const day = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
    expect(runOneOff({ kind: "report", day, project: null }, deps(sources))).toEqual({
      out: "terminall: that day hasn't started yet\n", err: "", code: 2 });
  });

  it("reports one project by its name, and says when there is no such project", () => {
    const sources = home();
    const printed = runOneOff({ kind: "report", day: "today", project: "proj" }, deps(sources));
    expect(printed.code).toBe(0);
    expect(printed.out).toContain("# terminALL report — proj — ");
    expect(printed.out).toContain("add a health check endpoint");
    const none = runOneOff({ kind: "report", day: "today", project: "nope" }, deps(sources));
    expect(none).toEqual({ out: "", code: 2,
      err: "terminall: no project called 'nope' — give its name as terminALL shows it, or its folder\n" });
  });

  it("finds no open cards without a saved inbox", () => {
    expect(pendingCards(null, "/tmp/proj", now)).toEqual([]);
    expect(pendingCards(join(tmpdir(), "no-such-folder", "agent-inbox.json"), "/tmp/proj", now)).toEqual([]);
  });

  it("explains a command line it can't follow", () => {
    expect(runOneOff({ kind: "error", message: "--project needs a project's name or folder" }, deps(home()))).toEqual({
      out: "", err: "terminall: error: --project needs a project's name or folder\n", code: 2 });
  });
});

describe("--json", () => {
  it("prints the open sessions with the Python snapshot's fields", () => {
    world = buildDemoWorld(tmpdir(), now);
    const printed = runOneOff({ kind: "json", all: false }, deps(demoSources(world, () => new Map(), () => now)));
    expect(printed.code).toBe(0);
    const sessions = JSON.parse(printed.out) as Record<string, unknown>[];
    expect(sessions.map((s) => s.name)).toEqual(["api-refactor", "csv-export-for-orders", "docs-site", "mobile-app"]);
    expect(Object.keys(sessions[0])).toEqual(["name", "sid", "agent", "status", "doing", "tty", "cwd", "title", "model",
      "cost_usd_est", "output_tokens", "total_tokens", "context_tokens", "context_window_est", "last_activity_ago", "subagents"]);
    const docs = sessions.find((s) => s.name === "docs-site")!;
    expect(docs.status).toBe("input?");
    expect(typeof docs.cost_usd_est).toBe("number");
    expect(sessions.find((s) => s.agent === "codex")!.cost_usd_est).toBeNull();
  });

  it("leaves closed sessions out unless --all asks for them", () => {
    const sources = home();
    expect(JSON.parse(runOneOff({ kind: "json", all: false }, deps(sources)).out)).toEqual([]);
    const all = JSON.parse(runOneOff({ kind: "json", all: true }, deps(sources)).out) as Record<string, unknown>[];
    expect(all.map((s) => [s.sid, s.status])).toEqual([["s-1", "closed"]]);
  });
});
