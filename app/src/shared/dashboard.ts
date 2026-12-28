// What the window shows of the dashboard: plain data (numbers, states, text) that the components format.
// Times are seconds since the epoch.
import type { AgentId } from "./agents";
import type { AgentNotice, AgentSummary } from "./agent";
import type { TagChip } from "./tags";

export type SessionStatus = "working" | "input?" | "idle" | "closed";

export interface SessionRow {
  sid: string;
  agent: AgentId;
  name: string;
  color: string;
  project: string;
  /** Its working folder (the sidebar puts it in the workspace that holds it). */
  cwd: string;
  live: boolean;
  busy: boolean;
  status: SessionStatus;
  statusSince: number;
  doing: string;
  stuck: boolean;
  /** Open and waiting for an answer, or possibly stuck (the Needs attention filter shows only these). */
  attention: boolean;
  started: number;
  lastTs: number;
  cost: number;           // all of it (Claude only: API-equivalent)
  costWindow: number;     // in the current 5-hour window
  output: number;         // output tokens
  contextPercent: number | null;
  model: string;
  tty: string;
  /** The app's terminal it runs in; null when it runs elsewhere (Terminal.app, an IDE…) or is closed. */
  terminal: string | null;
  /** The id its agent continues it by (Claude Code's session id, Codex's thread id); "" when not known. */
  resume: string;
  /** A background job Claude Code runs on its own; it often has the name of the session it was started from. */
  background: boolean;
  spark: number[];        // actions per bucket over the last 30 minutes, oldest first
  tags: TagChip[];        // its session tags (Settings › Tags)
}

/** One of Codex's plan windows: how much of it is used, and when it starts over. */
export interface CodexWindow {
  /** "5h", "week", or its length in minutes ("90m"). */
  label: string;
  usedPercent: number;
  /** Seconds since the epoch; 0 when unknown. */
  resetsAt: number;
}

/** How full a Codex plan window may be before an agent's Codex work waits for you. */
export const CODEX_FULL = 95;

export interface UsageSummary {
  open: number;
  working: number;
  window: { start: number; end: number } | null;
  windowCost: number;
  windowOutput: number;
  todayCost: number;
  todayOutput: number;
  /** Codex's plan limits ("5h 12% · week 3%"); empty when unknown. */
  codexLimits: string;
  /** Codex's plan windows as numbers, for the status bar's bars (the ones not reset since Codex wrote them). */
  codexWindows?: CodexWindow[];
  /** Claude Code may have changed its file format: what looks wrong, for the user (empty when all is well). */
  warning: string;
}

/** "dash", "enter" and "answer" are what terminALL did: typed into the session, submitted, answered its question. */
export type FeedKind = "tool" | "prompt" | "open" | "start" | "done" | "close" | "dash" | "enter" | "answer";

export interface FeedLine {
  ts: number;
  sid: string;
  name: string;
  color: string;
  kind: FeedKind;
  tool: string;           // for a tool: its name
  text: string;
  agent: boolean;         // from a subagent
  error: boolean;
  running: boolean;       // a tool still waiting for its result
}

/** The selected session in full, for the Details panel. */
export interface SessionDetails {
  sid: string;
  agent: AgentId;
  title: string;
  name: string;
  color: string;
  cwd: string;
  status: SessionStatus;
  doing: string;
  tty: string;
  pid: number | null;
  subagents: number;
  model: string;
  context: { used: number; window: number; percent: number | null; estimated: boolean } | null;
  total: { cost: number; output: number; tokens: number };
  sinceOpened: { cost: number; output: number } | null;
  inWindow: { cost: number; output: number };
  started: number;
  lastPrompt: string;
  lastReply: { ts: number; text: string } | null;
  /** The question on its screen, while it waits for an answer; null when it isn't asking. */
  question: SessionQuestion | null;
}

/** What a waiting session asks, for the Details panel (the answer view shows it in full). */
export interface SessionQuestion {
  prompt: string;
  choices: number;
  /** terminALL can pick one of its choices (else it is answered in its own window). */
  answerable: boolean;
}

/** A file a session edited recently: by a tool, or a change found on disk in its folder. */
export interface EditedFile {
  ts: number;
  path: string;
  name: string;
  /** Its folder from the session's folder ("." for the same, "…/a/b/c" when deep). */
  folder: string;
  tool: string;           // Edit, Write…, or "disk"
  sid: string;
  session: string;
  color: string;
}

/** The Recently edited files panel: every session's edits, or only the selected session's. */
export interface FilesPanel {
  title: string;
  all: boolean;
  rows: EditedFile[];
  empty: string;          // why there are none ("" when there are)
}

/** A recent commit in a repository the sessions work in. */
export interface CommitRow {
  hash: string;
  ts: number;
  repo: string;
  subject: string;
  claude: boolean;        // made with Claude Code
  tags: string[];
  unpushed: boolean;
  owner: string;          // the session working in its repository ("" when unknown)
}

/** A folder sessions ran in (its repository when it has one), to start a new session there. */
export interface Project {
  name: string;
  path: string;
}

export interface DashboardState {
  now: number;
  /** The user's home folder, to show paths with "~". */
  home: string;
  usage: UsageSummary;
  sessions: SessionRow[];
  feed: FeedLine[];
  /** The feed holds every session's lines (else only the selected session's: DashboardOptions.feedAll). */
  feedAll: boolean;
  /** Open sessions waiting for an answer or possibly stuck, whatever the table shows. */
  attention: number;
  /** Where sessions ran, most recent first. */
  projects: Project[];
  /** The selected session (DashboardOptions.feedFor) in full; null when none is selected. */
  details: SessionDetails | null;
  /** Recently edited files (rescanned every few seconds). */
  files: FilesPanel;
  /** Recent commits across the sessions' repositories, newest first (rescanned every few seconds). */
  commits: CommitRow[];
  /** The agents for the status bar: their steps in the background, and the agents that wait for you (null while off). */
  agent?: AgentSummary | null;
  /** What the agents tell since the last state, to show for a few seconds. */
  agentNotices?: AgentNotice[];
}

/** What the window chooses to see. */
export interface DashboardOptions {
  includeClosed: boolean;
  /** The selected session: its details, and its feed and files when those show only the selected session's. */
  feedFor: string | null;
  /** Recently edited files of every session (the default), or false: only the selected session's. */
  filesAll?: boolean;
  /** The live feed of every session (the default), or false: only the selected session's (feedFor). */
  feedAll?: boolean;
}

export const DashboardChannel = {
  state: "dashboard:state",
  options: "dashboard:options",
} as const;

export interface DashboardApi {
  /** The dashboard, about every second; returns a function that stops listening. */
  onState(listener: (state: DashboardState) => void): () => void;
  setOptions(options: DashboardOptions): void;
}
