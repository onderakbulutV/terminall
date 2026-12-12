// What the window shows of the dashboard: plain data (numbers, states, text) that the components format.
// Times are seconds since the epoch.

export type SessionStatus = "working" | "input?" | "idle" | "closed";

export interface SessionRow {
  sid: string;
  agent: "claude" | "codex";
  name: string;
  color: string;
  project: string;
  live: boolean;
  busy: boolean;
  status: SessionStatus;
  statusSince: number;
  doing: string;
  stuck: boolean;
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
  spark: number[];        // actions per bucket over the last 30 minutes, oldest first
}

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
  /** Claude Code may have changed its file format: what looks wrong, for the user (empty when all is well). */
  warning: string;
}

export type FeedKind = "tool" | "prompt" | "open" | "start" | "done" | "close";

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
  agent: "claude" | "codex";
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
  /** Where sessions ran, most recent first. */
  projects: Project[];
  /** The selected session (DashboardOptions.feedFor) in full; null when none is selected. */
  details: SessionDetails | null;
}

/** What the window chooses to see. */
export interface DashboardOptions {
  includeClosed: boolean;
  /** Only this session's feed (null: every session's). */
  feedFor: string | null;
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
