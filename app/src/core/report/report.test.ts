import { beforeEach, describe, expect, it } from "vitest";
import { Transcript } from "../claude/transcript";
import { assistant, HOME, tempDir, user } from "../testing/fixtures";
import { makeSession, readTranscript, toolEvent } from "../timeline/testing";
import { active, renderReport, reposUsed } from "./daily";
import { dayBounds } from "./period";
import { busyIn, dedupeCommits, inProject, renderProjectReport, touched } from "./project";
import { money, type Commit } from "./text";

let dir: string;
const now = Date.now() / 1000;

beforeEach(() => {
  dir = tempDir();
});

function session(name: string, lines: string[]) {
  return makeSession({ sid: name, name, cwd: "/tmp/proj", live: false, status: "", pid: null, tty: "-",
    main: readTranscript(dir, `${name}.jsonl`, lines) });
}

const write = (ts: number, id: string, path: string) =>
  assistant(ts, id, [{ type: "tool_use", id: `${id}-t`, name: "Write", input: { file_path: path } }]);

describe("dayBounds", () => {
  it("runs from local midnight to the next", () => {
    const [start, end] = dayBounds("2026-11-18", now);
    const s = new Date(start * 1000), e = new Date(end * 1000);
    expect([s.getFullYear(), s.getMonth() + 1, s.getDate(), s.getHours(), s.getMinutes(), s.getSeconds()]).toEqual([2026, 11, 18, 0, 0, 0]);
    expect([e.getFullYear(), e.getMonth() + 1, e.getDate(), e.getHours()]).toEqual([2026, 11, 19, 0]);
  });

  it("knows today, and refuses anything that isn't a date", () => {
    const [start, end] = dayBounds("today", now);
    expect(start <= now && now < end).toBe(true);
    for (const bad of ["yesterday", "2026-02-30", "2026-13-01", "18.11.2026"]) {
      expect(() => dayBounds(bad, now)).toThrow();
    }
  });
});

describe("the daily report", () => {
  it("lists the day's prompts, files and commits", () => {
    const [start, end] = dayBounds("today", now);
    const noon = start + 12 * 3600;
    const work = session("api", [
      user(start - 3600, "yesterday's question"),                                 // outside the day
      user(noon, "add a health check endpoint"),
      write(noon + 60, "m1", "/tmp/proj/health.py"),
      write(noon + 70, "m2", "/tmp/claude-1/scratch.txt"),                         // a scratch file
    ]);
    const idle = session("old", [user(start - 7200, "nothing today")]);
    const commits = new Map<string, Commit[]>([["/tmp/proj", [{ hash: "abc1234ffff", ts: noon + 120, subject: "Add a health check.", claude: true }]]]);
    const text = renderReport([work, idle], start, end, commits, HOME);
    for (const part of ["**1 session**", "1 prompt ·", "1 file edited", "1 commit", "## api", "add a health check endpoint",
      "- `health.py`", "`abc1234` ✦ Add a health check.", "### proj (`/tmp/proj`)", "≈$"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("## old");
    expect(text).not.toContain("yesterday's question");
    expect(text).not.toContain("scratch.txt");
  });

  it("says when a day was quiet", () => {
    const [start, end] = dayBounds("2026-01-01", now);
    expect(renderReport([], start, end, new Map(), HOME)).toContain("No Claude Code activity");
  });

  it("orders sessions by their first reply and finds the repos they used", () => {
    const [start, end] = dayBounds("today", now);
    const late = session("late", [write(start + 5 * 3600, "a", `${HOME}/other/x.py`)]);
    const early = session("early", [write(start + 3600, "b", "/tmp/proj/y.py")]);
    expect(active([late, early], start, end).map((s) => s.name)).toEqual(["early", "late"]);
    const other = `${HOME}/other`;                      // a folder its tools touched (only absolute paths count)
    const gitRoot = (d: string) => (d.startsWith("/tmp/proj") ? "/tmp/proj" : d.startsWith(other) ? other : null);
    expect(reposUsed([late, early], start, end, gitRoot)).toEqual(["/tmp/proj", other].sort());
  });

  it("writes dollars with grouping, rounding halves to even", () => {
    expect(money(1234.5)).toBe("1,234.50");
    expect(money(0.125)).toBe("0.12");
    expect(money(0)).toBe("0.00");
  });
});

describe("the project report", () => {
  it("covers both agents, failures, commits and open cards", () => {
    const [start, end] = dayBounds("2026-12-02", now);
    const noon = start + 12 * 3600;
    const claude = session("api", [
      user(noon, "add a health check endpoint"),
      write(noon + 60, "m1", "/tmp/proj/health.py"),
      user(noon + 61, [{ type: "tool_result", tool_use_id: "m1-t", is_error: true, content: "Permission denied" }]),
    ]);
    const codexT = new Transcript("codex.jsonl", { home: HOME });
    codexT.events.push(
      toolEvent({ ts: start + 10 * 3600, tool: "prompt", kind: "prompt", text: "Fix the login bug" }),
      toolEvent({ ts: start + 10 * 3600 + 30, tool: "Bash", text: "pytest -q tests/test_login.py", error: true }),
    );
    const codex = makeSession({ sid: "codex:1", name: "login-fix", cwd: "/tmp/proj", live: false, main: codexT, agent: "codex" });
    const other = makeSession({ sid: "x", name: "elsewhere", cwd: "/tmp/other", live: false });
    const gitRoot = (d: string) => (d.startsWith("/tmp/proj") ? "/tmp/proj" : null);
    const mine = [claude, codex, other].filter((s) => inProject(s, "/tmp/proj", gitRoot));
    expect(mine.map((s) => s.name)).toEqual(["api", "login-fix"]);                     // project isolation

    const shared: Commit = { hash: "abc1234ffff", ts: noon + 120, subject: "Add a health check.", claude: false };
    const commits = dedupeCommits(new Map([["/tmp/proj", [shared, { ...shared },
      { hash: "def5678aaaa", ts: noon, subject: "Fix login.", claude: false }]]]));
    const pending = [{ step: 2, state: "waiting for the earlier step", goal: "Implement the review", target: "Claude · api (ttys001)" }];
    const text = renderProjectReport({ project: "proj", root: "/tmp/proj", sessions: mine, start, end,
      commits: commits.get("/tmp/proj")!, pending, home: HOME, now });
    for (const part of ["- **Claude Code**: 1 session", "≈$", "- **Codex**: 1 session", "counts toward your ChatGPT plan",
      "## api (Claude Code)", "## login-fix (Codex)", "Fix the login bug", "add a health check endpoint",
      "## Failures (2)", "pytest -q tests/test_login.py", "· Write", "**Files changed (1)**", "- `health.py`",
      "## Commits (2)", "Task cards still open (now",
      "step 2 · waiting for the earlier step · Implement the review → Claude"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("elsewhere");
    expect(text.split("`abc1234`").length - 1).toBe(1);                                // deduplicated
    expect(text.indexOf("## login-fix")).toBeLessThan(text.indexOf("## api"));          // its first event was earlier
  });

  it("marks a session from a folder above the project, and a quiet day", () => {
    const [start, end] = dayBounds("2026-12-02", now);
    const t = new Transcript("p.jsonl", { home: HOME });
    t.dirs.set("/tmp/proj/src", start + 3600);
    t.events.push(toolEvent({ ts: start + 3600, tool: "Read", text: "src/a.py" }));
    const parent = makeSession({ sid: "p", name: "parent", cwd: "/tmp", live: false, main: t });
    expect(touched(parent, "/tmp/proj", start, end)).toBe(true);
    expect(touched(parent, "/tmp/pro", start, end)).toBe(false);
    expect(busyIn(parent, start, end)).toBe(true);
    const text = renderProjectReport({ project: "proj", root: "/tmp/proj", sessions: [parent], start, end, commits: [],
      pending: [], outside: new Set(["p"]), home: HOME, now });
    expect(text).toContain("## parent (Claude Code, from a folder above it)");
    const quiet = renderProjectReport({ project: "proj", root: "/tmp/proj", sessions: [], start, end, commits: [],
      pending: [], home: HOME, now });
    expect(quiet).toContain("No Claude Code or Codex activity in proj on this day.");
  });
});
