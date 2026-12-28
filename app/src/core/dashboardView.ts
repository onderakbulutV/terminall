// The dashboard as the window draws it: plain rows, the usage summary and the feed (shared/dashboard.ts).
import { AGENTS } from "@shared/agents";
import type {
  DashboardOptions, DashboardState, FeedLine, FilesPanel, Project, SessionDetails, SessionQuestion, SessionRow,
  UsageSummary,
} from "@shared/dashboard";
import { sparkCounts, todayStart } from "@shared/format";
import type { TagChip } from "@shared/tags";
import { attentionCount, needsAttention } from "./attention";
import { warningText } from "./claude/formatCheck";
import { limitsSummary, limitWindows } from "./codex/limits";
import type { Session } from "./claude/session";
import type { Dashboard } from "./dashboard";
import type { GitRoots } from "./git/root";
import { answerable, questionPrompt, questionTitle } from "./questions/question";
import type { SessionQuestions } from "./questions/watch";
import { commitRow, FILE_POOL, filesPanel } from "./recent/panels";
import type { RecentWork } from "./recent/recentWork";

const FEED_LINES = 120;
const PROJECTS = 12;

/** What the dashboard thread found besides the sessions: edits and commits (rescanned slower), questions on screen. */
export interface Findings {
  recent?: RecentWork;
  questions?: SessionQuestions;
}

/** A session's tag chips (none without tags). */
export type TagsOf = (s: Session) => TagChip[];

export function dashboardView(
  dashboard: Dashboard, git: GitRoots, feedWindow: number, now: number, options: DashboardOptions,
  terminals: Map<string, string> = new Map(), tagsOf: TagsOf = () => [], found: Findings = {},
): DashboardState {
  const start = dashboard.windowStart(now);
  const selected = dashboard.sessions.find((s) => s.sid === options.feedFor);
  return {
    now,
    home: git.home,
    usage: usageSummary(dashboard, now, start),
    sessions: dashboard.ordered(options.includeClosed, now).map((s) => sessionRow(s, git, now, start, terminals, tagsOf)),
    feed: options.feedAll === false && !options.feedFor ? []         // only the selected row's, and none is selected
      : feedLines(dashboard, now - feedWindow, options.feedAll === false ? options.feedFor : null),
    feedAll: options.feedAll !== false,
    attention: attentionCount(dashboard.sessions, now),
    projects: recentProjects(dashboard.sessions, git),
    details: details(selected, now, start, sessionQuestion(selected, found.questions)),
    files: recentFiles(dashboard.sessions, selected, options, git, found.recent),
    commits: (found.recent?.commits ?? []).map(commitRow),
  };
}

/** What a waiting session asks, for the Details panel. */
export function sessionQuestion(s: Session | undefined, questions: SessionQuestions | undefined): SessionQuestion | null {
  const q = questions?.find(s) ?? null;
  return s && q ? { prompt: questionPrompt(q) || questionTitle(q), choices: q.rows.length, answerable: answerable(s.agent, q) } : null;
}

/** The Recently edited files panel: everyone's (the default) or the selected session's. */
function recentFiles(sessions: Session[], selected: Session | undefined, options: DashboardOptions, git: GitRoots,
  recent: RecentWork | undefined): FilesPanel {
  const all = options.filesAll !== false;
  const edits = recent ? recent.edits(sessions, FILE_POOL) : [];
  return filesPanel(edits, all, selected ? { sid: selected.sid, name: selected.name } : null, git.home);
}

/** The selected session in full: what it is doing, where, its model, context, cost and its last exchange. */
export function details(s: Session | undefined, now: number, windowStart: number | null,
  question: SessionQuestion | null = null): SessionDetails | null {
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
      ? { used: context.used, window: context.window, percent: s.contextPercent(), estimated: !s.reportedWindow }
      : null,
    total: { cost: AGENTS[s.agent].priced ? all.cost : 0, output: all.output, tokens: all.total },
    sinceOpened: since && AGENTS[s.agent].priced ? { cost: since.cost, output: since.output } : null,
    inWindow: { cost: inWindow.cost, output: inWindow.output },
    started: s.started,
    lastPrompt: s.main?.lastPrompt ?? "",
    lastReply: reply ? { ts: reply.ts, text: reply.text } : null,
    question,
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
    codexWindows: limitWindows(dashboard.codexLimits, now),
    warning: dashboard.formatIssues.length ? warningText(dashboard.formatIssues, dashboard.claudeVersion) : "",
  };
}

export function sessionRow(
  s: Session, git: GitRoots, now: number, windowStart: number | null, terminals: Map<string, string> = new Map(),
  tagsOf: TagsOf = () => [],
): SessionRow {
  const { status, doing } = s.activity(now);
  const all = s.totals();
  return {
    sid: s.sid,
    agent: s.agent,
    name: s.name,
    color: s.color,
    project: git.projectOf(s.cwd),
    cwd: s.cwd,
    live: s.live,
    busy: s.isBusy,
    status,
    statusSince: s.statusSince,
    doing: s.background ? `background · ${doing}` : doing,
    stuck: s.live && s.isStuck(now),
    attention: needsAttention(s, now),
    started: s.started,
    lastTs: s.lastTs,
    cost: AGENTS[s.agent].priced ? all.cost : 0,
    costWindow: windowStart === null ? 0 : s.totals(windowStart).cost,
    output: all.output,
    contextPercent: s.live ? s.contextPercent() : null,
    model: s.model,
    tty: s.tty,
    terminal: s.live ? (terminals.get(s.tty) ?? null) : null,
    resume: s.resumeId,
    background: s.background,
    spark: sparkCounts(s.transcripts.flatMap((t) => t.events.map((e) => e.ts)), now),
    tags: tagsOf(s),
  };
}

/** The newest feed lines since `since`: every tool call and prompt, the status changes and what terminALL did;
 *  only session `only`'s when given. */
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
