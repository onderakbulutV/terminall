// Synthetic sessions, transcripts and timeline sources for the timeline and report tests.
import { readTail } from "../files";
import { DEFAULT_SETTINGS } from "../settings";
import { RAW_BUSY, Session, type SessionInit } from "../claude/session";
import { Transcript, type ToolEvent } from "../claude/transcript";
import { HOME, writeLines } from "../testing/fixtures";
import type { Shell, ShellCommand, TimelineSource } from "./source";

/** A transcript read from these lines, written to `dir`. */
export function readTranscript(dir: string, name: string, lines: string[]): Transcript {
  const t = new Transcript(writeLines(dir, name, lines), { home: HOME, trim: false });
  t.update(readTail);
  return t;
}

/** A tool call or prompt as a transcript holds it. */
export function toolEvent(fields: Partial<ToolEvent> & Pick<ToolEvent, "ts" | "tool">): ToolEvent {
  return { text: "", agent: false, path: "", kind: "tool", done: 0, error: false, detail: "", output: "", ...fields };
}

/** A session, open and working unless told otherwise. */
export function makeSession(fields: Partial<SessionInit> & Pick<SessionInit, "sid" | "name">): Session {
  return new Session({ cwd: "/tmp/proj", live: true, status: RAW_BUSY, pid: 1, tty: "ttys001", started: 0,
    statusSince: 0, main: null, agents: [], ...fields }, DEFAULT_SETTINGS);
}

/** A timeline source with nothing in it but what is given; a folder's project is its last name. */
export function makeSource(fields: Partial<TimelineSource> = {}): TimelineSource {
  return {
    now: Date.now() / 1000, recentHours: 24, home: HOME, sessions: [], terminals: [], flow: [],
    projectOf: (cwd) => cwd.split("/").filter(Boolean).pop() ?? "",
    shellCommands: [], shellLive: new Map(), shellProjects: new Map(), shellHistoryEnabled: true,
    ...fields,
  };
}

/** A recorded shell command. */
export function command(shell: Shell, seq: number, started: number, cwd: string, text: string,
  more: Partial<ShellCommand> = {}): ShellCommand {
  return { shell, seq, started, cwd, text, flags: "-", finished: null, status: null, ...more };
}
