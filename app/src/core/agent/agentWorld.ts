// The agents over the dashboard's thread: the sessions it routes to (the dashboard's), and the app's own
// terminals it types into (through the main process, which owns their PTYs). Thin I/O only; the logic is in
// chat*.ts and terminalWriter.ts.
import { existsSync } from "node:fs";
import type { Dashboard } from "../dashboard";
import type { GitRoots } from "../git/root";
import type { TtyProcessTable } from "../system/processes";
import type { ChatSession, ChatWorld } from "./chatWorld";
import type { TerminalIo } from "./terminalWriter";

/** The dashboard's sessions as the chat reads them. `refresh` reads them again, new transcripts included. */
export function dashboardWorld(dashboard: Dashboard, git: GitRoots, clock: () => number,
  terminalOnTty: () => ReadonlyMap<string, string>,
  folders: () => readonly string[] = () => []): ChatWorld {
  return {
    get sessions(): readonly ChatSession[] {
      return dashboard.sessions;
    },
    get folders(): readonly string[] {        // besides the sessions' own: the folders the app's terminals are in
      return folders();
    },
    folderExists: (path) => existsSync(path),
    gitRoot: (path) => git.rootOf(path),
    runsHere: (tty) => terminalOnTty().has(tty),
    find: (sid) => dashboard.sessions.find((s) => s.sid === sid),
    refresh: async () => {
      dashboard.rescan();                      // a first prompt creates the transcript, or links a Codex window
      dashboard.refresh(clock());
    },
    addFlow: (ts, sid, name, kind, text) => dashboard.addFlow(ts, sid, name, kind, text),   // typed, submitted
  };
}

/** One request to the main process about one of its terminals. */
export type TerminalOp = { kind: "write"; terminal: string; data: string } | { kind: "screen"; terminal: string };

/** Asks the main process; resolves with its answer (a write: whether the terminal was there; a screen: its text). */
export type AskMain = (op: TerminalOp) => Promise<unknown>;

/** The app's terminals, reached through the main process. */
export function appTerminals(ask: AskMain, terminalOnTty: () => ReadonlyMap<string, string>,
  ttyProcesses: TtyProcessTable): TerminalIo {
  return {
    terminalOn: (tty) => terminalOnTty().get(tty) ?? null,
    screen: async (terminal) => {
      const text = await ask({ kind: "screen", terminal });
      return typeof text === "string" ? text : null;
    },
    write: async (terminal, data) => (await ask({ kind: "write", terminal, data })) === true,
    agentInFront: (tty, agent) => (ttyProcesses().get(tty) ?? [])
      .some((p) => p.pgid === p.tpgid && (p.name.toLowerCase().includes(agent) || p.args.toLowerCase().split(/\s+/)[0].includes(agent))),
    sleep: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
  };
}

/** Requests to the main process by id, answered in any order. */
export class MainRequests {
  private next = 1;
  private readonly waiting = new Map<number, (result: unknown) => void>();

  constructor(private readonly post: (id: number, op: TerminalOp) => void) {}

  ask: AskMain = (op) => new Promise((resolve) => {
    const id = this.next++;
    this.waiting.set(id, resolve);
    this.post(id, op);
  });

  answered(id: number, result: unknown): void {
    this.waiting.get(id)?.(result);
    this.waiting.delete(id);
  }
}
