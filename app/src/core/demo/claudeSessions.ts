// The demo's three Claude Code sessions, written as Claude Code writes them: a record per process in
// sessions/<pid>.json and a transcript in projects/<folder>/<session id>.jsonl. Made-up work only.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeTranscript } from "./claudeTranscript";
import { PYTEST_FAILURE } from "./texts";

/** One open demo session: its fake process, terminal and what Claude Code says it is doing. */
export interface DemoClaudeSession {
  pid: number;
  tty: string;
  name: string;
  folder: string;          // the project folder's name, inside the demo's projects folder
  status: string;          // Claude Code's raw status
  since: number;           // seconds before now its status last changed
  uptime: number;          // seconds before now it started
  transcript: (now: number, cwd: string) => ClaudeTranscript;
}

function apiSession(now: number, cwd: string): ClaudeTranscript {
  const t = new ClaudeTranscript(cwd, "claude-opus-5-5", "Rate limiting for the public API");
  const f = (...p: string[]) => join(cwd, ...p);
  const tests = { command: "pytest -q", description: "Run the API test suite" };
  t.prompt(now - 1500, "Add rate limiting to the public API and cover it with tests");
  t.tool(now - 1480, "Read", { file_path: f("src", "app.py") }, 42_000);
  t.tool(now - 1460, "Grep", { pattern: "@router\\.(get|post)" }, 46_000);
  t.tool(now - 1400, "Write", { file_path: f("src", "middleware", "rate_limit.py") }, 58_000);
  t.tool(now - 1330, "Edit", { file_path: f("src", "app.py") }, 63_000);
  t.tool(now - 1250, "Write", { file_path: f("tests", "test_rate_limit.py") }, 71_000);
  t.tool(now - 1190, "Bash", tests, 84_000, { error: true, took: 38, output: PYTEST_FAILURE });
  t.tool(now - 1100, "Edit", { file_path: f("src", "middleware", "rate_limit.py") }, 92_000);
  t.reply(now - 1040, "Rate limiting is in place: 100 requests per minute per API key, with a `Retry-After` "
    + "header on 429 responses. All 214 tests pass.", 96_000);
  t.prompt(now - 400, "Now make the limit configurable per plan and update the docs");
  t.tool(now - 380, "Read", { file_path: f("src", "settings.py") }, 101_000);
  t.tool(now - 300, "Edit", { file_path: f("src", "settings.py") }, 109_000);
  t.tool(now - 210, "Edit", { file_path: f("src", "middleware", "rate_limit.py") }, 114_000);
  t.tool(now - 120, "Agent", { description: "Update the API reference for rate limits" }, 117_000, { took: 70 });
  t.tool(now - 35, "Bash", tests, 118_000, { done: false });
  return t;
}

function docsSession(now: number, cwd: string): ClaudeTranscript {
  const t = new ClaudeTranscript(cwd, "claude-sonnet-5-5", "Getting-started guide for the new CLI");
  const guide = join(cwd, "docs", "getting-started.md");
  t.prompt(now - 2400, "Rewrite the getting-started guide for the new CLI");
  t.tool(now - 2380, "Read", { file_path: guide }, 31_000);
  t.tool(now - 2300, "WebFetch", { url: "https://example.com/cli/changelog" }, 39_000);
  t.tool(now - 2200, "Write", { file_path: guide }, 52_000);
  t.reply(now - 2150, "The guide now follows the new `acme init` flow and has a troubleshooting section.", 54_000);
  t.prompt(now - 260, "Build the site and deploy a preview");
  t.tool(now - 240, "Bash", { command: "npm run build", description: "Build the docs site" }, 141_000, { took: 52 });
  t.tool(now - 95, "Bash", { command: "npx deploy --preview", description: "Deploy a preview of the docs site" },
    152_000, { done: false });
  return t;
}

function mobileSession(now: number, cwd: string): ClaudeTranscript {
  const t = new ClaudeTranscript(cwd, "claude-opus-5-5", "Empty order list crash");
  const f = (...p: string[]) => join(cwd, ...p);
  t.prompt(now - 6300, "The app crashes when a customer has no orders yet. Find out why and fix it");
  t.tool(now - 6280, "Grep", { pattern: "orders.first" }, 22_000);
  t.tool(now - 6250, "Read", { file_path: f("app", "screens", "OrderList.tsx") }, 27_000);
  t.tool(now - 6180, "Edit", { file_path: f("app", "screens", "OrderList.tsx") }, 33_000);
  t.tool(now - 6100, "Write", { file_path: f("app", "screens", "__tests__", "OrderList.test.tsx") }, 38_000);
  t.tool(now - 6020, "Bash", { command: "npm test", description: "Run the app's unit tests" }, 40_000, { took: 25 });
  t.reply(now - 5700, "Fixed: `OrderList` read `orders[0]` before checking the list was empty.\n\n"
    + "**What changed**\n"
    + "- The screen shows the empty state when a customer has no orders\n"
    + "- A new test covers the empty list\n\n"
    + "```tsx\nif (orders.length === 0) return <EmptyOrders />;\n```", 41_000);
  return t;
}

export const CLAUDE_SESSIONS: readonly DemoClaudeSession[] = [
  { pid: 51001, tty: "ttys001", name: "api-refactor", folder: "acme-api", status: "busy", since: 400, uptime: 5400,
    transcript: apiSession },
  { pid: 51002, tty: "ttys002", name: "docs-site", folder: "docs-site", status: "waiting", since: 90, uptime: 3000,
    transcript: docsSession },
  { pid: 51003, tty: "ttys003", name: "mobile-app", folder: "mobile-app", status: "idle", since: 5700, uptime: 9000,
    transcript: mobileSession },
];

/** The session id of the demo's nth Claude session (from 0). */
export const sessionId = (index: number): string => `00000000-0000-4000-8000-00000000000${index + 1}`;

/** Writes the sessions' records and transcripts into `claudeDir`; `projects`: where their folders are. */
export function writeClaudeSessions(claudeDir: string, projects: string, now: number): void {
  mkdirSync(join(claudeDir, "sessions"), { recursive: true });
  CLAUDE_SESSIONS.forEach((s, i) => {
    const sid = sessionId(i);
    const cwd = join(projects, s.folder);
    writeFileSync(join(claudeDir, "sessions", `${s.pid}.json`), JSON.stringify({
      pid: s.pid, sessionId: sid, cwd, name: s.name, status: s.status,
      startedAt: Math.round((now - s.uptime) * 1000), statusUpdatedAt: Math.round((now - s.since) * 1000),
    }));
    const project = join(claudeDir, "projects", cwd.replace(/[/.]/g, "-"));
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, `${sid}.jsonl`), s.transcript(now, cwd).lines.join("\n") + "\n");
  });
}
