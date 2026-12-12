// The dashboard as the window draws it: plain rows, the usage summary and the feed (shared/dashboard.ts).
import type { DashboardOptions, DashboardState, FeedLine, Project, SessionDetails, SessionRow, UsageSummary } from "@shared/dashboard";
import { sparkCounts, todayStart } from "@shared/format";
import { warningText } from "./claude/formatCheck";
import { limitsSummary } from "./codex/limits";
import type { Session } from "./claude/session";
import type { Dashboard } from "./dashboard";
import type { GitRoots } from "./git/root";

const FEED_LINES = 120;
const PROJECTS = 12;

export function dashboardView(
  dashboard: Dashboard, git: GitRoots, feedWindow: number, now: number, options: DashboardOptions,
  terminals: Map<string, string> = new Map(),
): DashboardState {
  const start = dashboard.windowStart(now);
  return {
    now,
    home: git.home,
    usage: usageSummary(dashboard, now, start),
    sessions: dashboard.ordered(options.includeClosed, now).map((s) => sessionRow(s, git, now, start, terminals)),
    feed: feedLines(dashboard, now - feedWindow, options.feedFor),
    projects: recentProjects(dashboard.sessions, git),
    details: details(dashboard.sessions.find((s) => s.sid === options.feedFor), now, start),
  };
}

/** The selected session in full: what it is doing, where, its model, context, cost and its last exchange. */
export function details(s: Session | undefined, now: number, windowStart: number | null): SessionDetails | null {
  if (!s) return null;
  const { status, doing } = s.activity(now);
  const context = s.context();
  const all = s.totals();
  const since = s.started ? s.totals(s.started) : null;
  const inWindow = windowStart === null ? { cost: 0, output: 0 } : s.totals(windowStart);
  const reply = [...(s.main?.turns ?? [])].reverse().find((t) => t.role === "assistant");
  return {
    sid: s.sid, agent: s.agent, title: s.title || s.name, name: s.name, color: s.color, cwd: s.cwd,
    status, doing, tty: s.tty, pid: s.pid, subagents: s.agents.length, model: s.model,
    context: context.used
      ? { used: context.used, window: context.window, percent: s.contextPercent(), estimated: s.agent === "claude" }
      : null,
    total: { cost: s.agent === "claude" ? all.cost : 0, output: all.output, tokens: all.total },
    sinceOpened: since && s.agent === "claude" ? { cost: since.cost, output: since.output } : null,
    inWindow: { cost: inWindow.cost, output: inWindow.output },
    started: s.started,
    lastPrompt: s.main?.lastPrompt ?? "",
    lastReply: reply ? { ts: reply.ts, text: reply.text } : null,
  };
}

/** The folders sessions ran in, as their repositories when they have one, most recently used first. */
export function recentProjects(sessions: Session[], git: GitRoots): Project[] {
  const byPath = new Map<string, number>();
  for (const s of sessions) {
    if (!s.cwd) continue;
    const path = git.rootOf(s.cwd) ?? s.cwd;
    byPath.set(path, Math.max(byPath.get(path) ?? 0, s.lastTs, s.live ? Infinity : 0));
  }
  return [...byPath]
    .sort((a, b) => b[1] - a[1])
    .slice(0, PROJECTS)
    .map(([path]) => ({ name: path.slice(path.lastIndexOf("/") + 1) || path, path }));
}

function usageSummary(dashboard: Dashboard, now: number, start: number | null): UsageSummary {
  const live = dashboard.sessions.filter((s) => s.live);
  const window = start === null ? null : { start, end: dashboard.usageWindow!.end };
  const inWindow = start === null ? { cost: 0, output: 0 } : dashboard.totalsSince(start);
  const today = dashboard.totalsSince(todayStart(now));
  return {
    open: live.length,
    working: live.filter((s) => s.isBusy).length,
    window,
    windowCost: inWindow.cost,
    windowOutput: inWindow.output,
    todayCost: today.cost,
    todayOutput: today.output,
    codexLimits: limitsSummary(dashboard.codexLimits, now, false),
    warning: dashboard.formatIssues.length ? warningText(dashboard.formatIssues, dashboard.claudeVersion) : "",
  };
}

export function sessionRow(
  s: Session, git: GitRoots, now: number, windowStart: number | null, terminals: Map<string, string> = new Map(),
): SessionRow {
  const { status, doing } = s.activity(now);
  const all = s.totals();
  return {
    sid: s.sid,
    agent: s.agent,
    name: s.name,
    color: s.color,
    project: git.projectOf(s.cwd),
    live: s.live,
    busy: s.isBusy,
    status,
    statusSince: s.statusSince,
    doing,
    stuck: s.live && s.isStuck(now),
    started: s.started,
    lastTs: s.lastTs,
    cost: s.agent === "claude" ? all.cost : 0,
    costWindow: windowStart === null ? 0 : s.totals(windowStart).cost,
    output: all.output,
    contextPercent: s.live ? s.contextPercent() : null,
    model: s.model,
    tty: s.tty,
    terminal: s.live ? (terminals.get(s.tty) ?? null) : null,
    spark: sparkCounts(s.transcripts.flatMap((t) => t.events.map((e) => e.ts)), now),
  };
}

/** The newest feed lines since `since`: every tool call and prompt, and the status changes. */
function feedLines(dashboard: Dashboard, since: number, only: string | null): FeedLine[] {
  const lines: FeedLine[] = [];
  for (const s of dashboard.sessions) {
    if (only && s.sid !== only) continue;
    for (const t of s.transcripts) {
      for (const e of t.events) {
        if (e.ts < since) continue;
        lines.push({ ts: e.ts, sid: s.sid, name: s.name, color: s.color, kind: e.kind, tool: e.tool, text: e.text,
          agent: e.agent, error: e.error, running: e.kind === "tool" && !e.done });
      }
    }
  }
  for (const e of dashboard.feed.events) {
    if (e.ts < since || (only && e.sid !== only)) continue;
    lines.push({ ts: e.ts, sid: e.sid, name: e.name, color: e.color, kind: e.kind, tool: "", text: e.text,
      agent: false, error: false, running: false });
  }
  return lines.sort((a, b) => b.ts - a.ts).slice(0, FEED_LINES);
}
