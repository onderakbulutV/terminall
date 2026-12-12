// What the timeline reads: plain values the caller gathers from its sessions, feed and terminals.
import type { Session } from "../claude/session";

export const TERM_PREFIX = "term:";

/** A terminal row's key is "term:<tty>". */
export const isTerminalKey = (key: string | null | undefined): key is string =>
  typeof key === "string" && key.startsWith(TERM_PREFIX);

/** One line of the live feed: a status change, terminal activity, or something terminALL sent.
 *  StatusFeed's events fit it as they are. */
export interface FlowEvent {
  ts: number;
  sid: string;         // the row's key
  name: string;
  kind: string;        // start, done, open, close, topen, tstart, tdone, tclose, dash, enter, tcmd, answer, ctrlc, closewin
  text: string;
  shell?: number;      // a terminal command seen by polling: the pid of the shell that started it (0: unknown)
}

/** One shell instance (a zsh that sourced the integration; `exec zsh` starts a new one with the same pid). */
export interface Shell {
  id: string;
  pid: number;
  tty: string;
  started: number;
}

/** A command the zsh integration recorded. */
export interface ShellCommand {
  shell: Shell;
  seq: number;
  started: number;
  cwd: string;
  text: string;
  flags: string;              // "-" as typed, "t" cut short, "u" the typed text wasn't available
  finished: number | null;
  status: number | null;      // null: no finish recorded (yet)
}

/** A plain terminal row. */
export interface TerminalRow {
  tty: string;
  label: string;
  cwd: string;
  idle: boolean;
}

export interface TimelineSource {
  now: number;
  /** The history window, in hours. */
  recentHours: number;
  home: string;
  sessions: Session[];
  /** The project a folder belongs to ("" when none). */
  projectOf: (cwd: string) => string;
  terminals: TerminalRow[];
  flow: FlowEvent[];
  shellCommands: ShellCommand[];
  /** Open recorded shells: shell id -> the tty it runs in. */
  shellLive: Map<string, string>;
  /** The project of each recorded command's starting folder. */
  shellProjects: Map<string, string>;
  shellHistoryEnabled: boolean;
  /** Seconds between terminal rescans: a polled finish may be noticed this late. */
  terminalRescan?: number;
}

export const findTerminal = (source: TimelineSource, key: string | null): TerminalRow | undefined =>
  isTerminalKey(key) ? source.terminals.find((t) => TERM_PREFIX + t.tty === key) : undefined;
