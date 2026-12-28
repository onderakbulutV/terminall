// The command line's one-off jobs, printed instead of opening the window: --report (a day's work, or one project's
// with --project) and --json (the sessions now). The Python report.py's print_report and print_project_report, and
// snapshot.py's JSON. Reads only; the caller writes `out` to stdout and `err` to stderr, and exits with `code`.
import { AGENTS } from "@shared/agents";
import { existsSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { ago, shortPath } from "@shared/format";
import { CardIds, DELIVERED, targetLabel } from "../agent/drafts";
import { Inbox } from "../agent/inbox";
import { warningText } from "../claude/formatCheck";
import type { PriceTable } from "../claude/pricing";
import type { Session } from "../claude/session";
import type { Dashboard } from "../dashboard";
import { dashboardOn } from "../dashboardOn";
import { commitsBetween } from "../git/commits";
import { GitRoots } from "../git/root";
import { repoCandidates } from "../git/sessionRepos";
import { renderReport, reposUsed } from "../report/daily";
import { dayBounds } from "../report/period";
import { dedupeCommits, inProject, renderProjectReport, touched, type PendingCard } from "../report/project";
import type { Commit } from "../report/text";
import { DEFAULT_SETTINGS, type CoreSettings } from "../settings";
import type { Sources } from "../sources";
import type { OneOff } from "./args";

export interface OneOffDeps {
  /** Where the sessions are read from: this Mac, or the demo's world. */
  sources: Sources;
  settings?: CoreSettings;
  prices?: PriceTable;
  /** The agents' saved steps (the project report lists the open ones); null: none. */
  inboxPath: string | null;
  now: number;
  /** A day's commits in a repository (git log); the tests give their own. */
  commits?: (root: string, since: number, until: number) => Commit[];
}

export interface Printed {
  out: string;
  err: string;
  code: number;
}

const HOUR = 3600;

/** Runs a one-off job: what to print, and the exit code. */
export function runOneOff(job: OneOff, deps: OneOffDeps): Printed {
  if (job.kind === "error") return { out: "", err: `terminall: error: ${job.message}\n`, code: 2 };
  if (job.kind === "json") return snapshot(job.all, deps);
  return job.project === null ? dailyReport(job.day, deps) : projectReport(job.day, job.project, deps);
}

/** The day's bounds, or the message for a day that isn't one. */
function bounds(day: string, now: number): [number, number] | string {
  try {
    return dayBounds(day, now);
  } catch {
    return `terminall: --report takes 'today' or a date like 2026-11-18, not '${day}'\n`;
  }
}

/** The sessions read once, every event kept (a report counts the whole day), and the file-format warning. */
function readOnce(deps: OneOffDeps, settings: CoreSettings, trim: boolean): { dashboard: Dashboard; err: string } {
  const dashboard = dashboardOn(deps.sources, settings, deps.sources.screen, deps.prices, trim);
  deps.sources.tick(deps.now);
  dashboard.refresh(deps.now);
  const issues = dashboard.formatIssuesNow;           // a one-off read can't wait for an issue to last
  return { dashboard, err: issues.length ? `terminall: ${warningText(issues, dashboard.claudeVersion)}\n` : "" };
}

/** Settings that read the history back to the start of the day. */
function sinceDay(deps: OneOffDeps, start: number, codex: boolean): CoreSettings {
  return { ...(deps.settings ?? DEFAULT_SETTINGS), historyHours: (deps.now - start) / HOUR + 1, codex };
}

function dailyReport(day: string, deps: OneOffDeps): Printed {
  const range = bounds(day, deps.now);
  if (typeof range === "string") return { out: range, err: "", code: 2 };
  const [start, end] = range;
  if (start > deps.now) return { out: "terminall: that day hasn't started yet\n", err: "", code: 2 };
  const { dashboard, err } = readOnce(deps, sinceDay(deps, start, false), false);      // Claude Code's day
  const git = new GitRoots(deps.sources.home);
  const commitsOf = deps.commits ?? commitsBetween;
  const commits = new Map<string, Commit[]>();
  for (const root of reposUsed(dashboard.sessions, start, end, (dir) => git.rootOf(dir))) {
    const found = commitsOf(root, start, end);
    if (found.length) commits.set(root, found);
  }
  return { out: renderReport(dashboard.sessions, start, end, commits, deps.sources.home) + "\n", err, code: 0 };
}

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** The repository root of a project name or folder, or why there is none. */
export function findProject(sessions: Session[], wanted: string, git: GitRoots, now: number):
  { root: string } | { why: string } {
  const folder = resolve(wanted.replace(/^~(?=\/|$)/, git.home));
  if (isFolder(folder)) return { root: git.rootOf(folder) ?? folder };
  const roots = new Set(sessions.filter((s) => s.cwd).map((s) => git.rootOf(s.cwd) ?? s.cwd));
  for (const root of repoCandidates(sessions, git, now).keys()) roots.add(root);
  const name = (root: string) => basename(root.replace(/\/+$/, "")).toLowerCase();
  const matches = [...roots].filter((r) => r && name(r) === wanted.toLowerCase()).sort();
  if (matches.length === 1) return { root: matches[0] };
  if (matches.length) {
    return { why: `several projects are called '${wanted}': ${matches.map((m) => shortPath(m, git.home)).join(", ")} — give its folder` };
  }
  return { why: `no project called '${wanted}' — give its name as terminALL shows it, or its folder` };
}

/** The agents' steps for this project that aren't delivered, as the saved inbox holds them now. */
export function pendingCards(inboxPath: string | null, root: string, now: number): PendingCard[] {
  if (!inboxPath || !existsSync(inboxPath)) return [];
  const { cards } = new Inbox({ path: inboxPath, ids: new CardIds(), clock: () => now }).load(now, true);
  return cards.filter((c) => c.owner && c.root === root && c.state !== DELIVERED)
    .map((c) => ({ step: c.round, state: c.state, goal: c.goal, target: c.target ? targetLabel(c.target) : "" }));
}

function projectReport(day: string, project: string, deps: OneOffDeps): Printed {
  const range = bounds(day, deps.now);
  if (typeof range === "string") return { out: range, err: "", code: 2 };
  const [start, end] = range;
  const { dashboard, err } = readOnce(deps, sinceDay(deps, start, true), false);
  const git = new GitRoots(deps.sources.home);
  const sessions = dashboard.sessions;
  const found = findProject(sessions, project, git, deps.now);
  if ("why" in found) return { out: "", err: `${err}terminall: ${found.why}\n`, code: 2 };
  const { root } = found;
  const mine = sessions.filter((s) => inProject(s, root, (dir) => git.rootOf(dir)));
  const outside = sessions.filter((s) => !mine.includes(s) && touched(s, root, start, end));
  const commits = dedupeCommits(new Map([[root, (deps.commits ?? commitsBetween)(root, start, end)]])).get(root) ?? [];
  const text = renderProjectReport({
    project: basename(root.replace(/\/+$/, "")), root, sessions: [...mine, ...outside], start, end, commits,
    pending: pendingCards(deps.inboxPath, root, deps.now), outside: new Set(outside.map((s) => s.sid)),
    home: deps.sources.home, now: deps.now,
  });
  return { out: text + "\n", err, code: 0 };
}

/** One session as --json prints it (the Python snapshot's fields and names). */
export function sessionJson(s: Session, now: number): Record<string, unknown> {
  const { cost, output, total } = s.totals();
  const { status, doing } = s.activity(now);
  const context = s.context();
  return {
    name: s.name, sid: s.sid, agent: s.agent, status, doing, tty: s.tty, cwd: s.cwd, title: s.title, model: s.model,
    cost_usd_est: AGENTS[s.agent].priced ? Math.round(cost * 1e4) / 1e4 : null,
    output_tokens: output, total_tokens: total, context_tokens: context.used, context_window_est: context.window,
    last_activity_ago: ago(s.lastTs, now), subagents: s.agents.length,
  };
}

function snapshot(all: boolean, deps: OneOffDeps): Printed {
  const { dashboard, err } = readOnce(deps, deps.settings ?? DEFAULT_SETTINGS, true);
  const sessions = dashboard.ordered(all, deps.now).map((s) => sessionJson(s, deps.now));
  return { out: JSON.stringify(sessions, null, 2) + "\n", err, code: 0 };
}
