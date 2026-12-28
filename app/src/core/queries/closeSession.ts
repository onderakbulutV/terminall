// Closing an open Claude Code or Codex session from the window: its process is asked to end (Claude Code's own
// background jobs through `claude stop`, since one ended any other way starts again). Its conversation is kept by
// the agent, so it can be continued later. Only a session listed as open, whose process still is that agent, is
// closed: a pid used again by another program is never signalled.
import { AGENT_IDS, AGENTS } from "@shared/agents";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { findCli } from "../agent/cli";
import type { Session } from "../claude/session";
import { processTable, type ProcessTable } from "../system/processes";
import { problemText } from "@shared/problems";

export interface CloseResult {
  closed: boolean;
  /** Why it wasn't closed, for the window to show. */
  error: string;
}

/** What closing a session does to the system: tests and the demo give their own. */
export interface SessionCloser {
  processes: ProcessTable;
  /** Asks a process to end. */
  end(pid: number): void;
  /** Stops one of Claude Code's background jobs by its id. */
  stopBackground(id: string): Promise<void>;
}

const AGENT_COMMAND = new RegExp(`${AGENT_IDS.map((a) => AGENTS[a].command).join("|")}|node`, "i");

export async function closeSession(sid: string, sessions: Session[], closer: SessionCloser): Promise<CloseResult> {
  const s = sessions.find((x) => x.sid === sid);
  if (!s?.live || !s.pid) return { closed: false, error: "That session isn't open any more." };
  const command = closer.processes([s.pid]).get(s.pid)?.command ?? "";
  if (!AGENT_COMMAND.test(command)) return { closed: false, error: "That session's process has already ended." };
  try {
    if (s.agent === "claude" && s.background) await closer.stopBackground(s.jobId || s.sid.slice(0, 8));
    else closer.end(s.pid);
    return { closed: true, error: "" };
  } catch (e) {
    return { closed: false, error: `The session couldn't be closed: ${problemText(e)}` };
  }
}

/** This Mac: a polite end signal, and Claude Code's own command for its background jobs. */
export const systemCloser: SessionCloser = {
  processes: processTable,
  end: (pid) => process.kill(pid, "SIGTERM"),
  stopBackground: (id) => new Promise((resolve, reject) => {
    // looked for where its installer puts it too: an app opened from Finder has a bare PATH
    const claude = findCli("claude", process.env.PATH ?? "", homedir());
    if (!claude) { reject(new Error("Claude Code isn't installed, or isn't on your PATH.")); return; }
    execFile(claude, ["stop", id], { timeout: 15_000 }, (error) => (error ? reject(error) : resolve()));
  }),
};

const MADE_UP = "the demo's sessions are made up";

/** The demo's sessions are made up: nothing on this Mac is touched, and closing one says so. */
export const demoCloser: SessionCloser = {
  processes: (pids) => new Map(pids.map((pid) => [pid, { tty: "??", command: "claude" }])),
  end: () => { throw new Error(MADE_UP); },
  stopBackground: async () => { throw new Error(MADE_UP); },
};
