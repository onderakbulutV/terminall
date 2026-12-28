// What is open now, as the main process needs it to act on a row (the command bar, the Library's check,
// presets): each session's folder and terminal, and the app's plain terminals. Answered by the dashboard thread.

import type { AgentId } from "./agents";

/** A Claude Code or Codex session the dashboard lists. */
export interface RowInfo {
  sid: string;
  name: string;
  agent: AgentId;
  /** Its working folder ("" when unknown). */
  cwd: string;
  live: boolean;
  /** The app's terminal it runs in; null when it runs elsewhere or is closed. */
  terminal: string | null;
}

/** One of the app's terminals that runs no session. */
export interface PlainTerminal {
  id: string;
  cwd: string;
}

export interface OpenNow {
  /** The live sessions. */
  sessions: RowInfo[];
  terminals: PlainTerminal[];
}
