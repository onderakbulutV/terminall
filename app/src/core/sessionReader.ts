// How the dashboard gets an agent's sessions: each agent has a reader, and one without its own still shows every window
// it runs in (WindowSessions), with the status it tells its terminal.
import { basename } from "node:path";
import { AGENTS, type AgentId } from "@shared/agents";
import { RAW_BUSY, RAW_IDLE, RAW_WAITING, Session } from "./claude/session";
import type { Owner } from "./codex/owners";
import type { ProgramState, ProgramStatus } from "./programStatus";
import type { CoreSettings } from "./settings";
import type { TtyProcess, TtyProcessTable, WorkingDirs } from "./system/processes";

export interface SessionScan {
  sessions: Session[];
  /** sid -> who its tags belong to. */
  owners: Map<string, Owner>;
  /** A window's own owner -> its session's, for windows whose session became known. */
  adoptions?: Map<string, string>;
}

export interface SessionReader {
  scan(now: number): SessionScan;
  /** Looks for new sessions on the next scan, whenever it last did. */
  rescan(): void;
}

/** A terminal window an agent runs in. */
export interface AgentWindow {
  pid: number;
  tty: string;
  started: number;
  cwd: string;
}

const RESCAN = 2.5;            // seconds between looks for processes

/** The windows an agent runs in: one per terminal, its first process. `skip`: arguments of processes that aren't one. */
export class AgentWindows {
  private windows: AgentWindow[] = [];
  private cwds = new Map<number, string>();
  private last = -Infinity;

  constructor(private readonly agent: AgentId, private readonly processes: TtyProcessTable, private readonly workingDirs: WorkingDirs,
    private readonly skip: (args: string) => boolean = () => false) {}

  rescan(): void {
    this.last = -Infinity;
  }

  now(now: number): AgentWindow[] {
    if (now - this.last <= RESCAN) return this.windows;
    this.last = now;
    const { command } = AGENTS[this.agent];
    const found: { tty: string; p: TtyProcess }[] = [];
    for (const [tty, all] of this.processes()) {
      const mine = all.filter((p) => p.name === command && !this.skip(p.args)).sort((a, b) => a.pid - b.pid);
      if (mine.length) found.push({ tty, p: mine[0] });
    }
    const fresh = found.map(({ p }) => p.pid).filter((pid) => !this.cwds.has(pid));
    if (fresh.length) for (const [pid, dir] of this.workingDirs(fresh)) this.cwds.set(pid, dir);
    const kept = new Map(found.flatMap(({ p }) => (this.cwds.has(p.pid) ? [[p.pid, this.cwds.get(p.pid)!] as const] : [])));
    this.cwds = kept;
    this.windows = found.map(({ tty, p }) => ({ pid: p.pid, tty, started: now - p.sec, cwd: kept.get(p.pid) ?? "" }));
    return this.windows;
  }
}

/** What the program in a terminal says of itself; null when it says nothing, or the terminal isn't one of the app's. */
export type ProgramOf = (tty: string) => ProgramStatus | null;

const RAW: Record<ProgramState, string> = { idle: RAW_IDLE, done: RAW_IDLE, error: RAW_IDLE, working: RAW_BUSY, blocked: RAW_WAITING };

/** The status an agent gives itself in its window's terminal ("" when it gives none), and what it says of it. */
export function toldBy(agent: AgentId, told: ProgramStatus | null): { status: string; saying: string } {
  if (!told || (told.app && !told.app.startsWith(AGENTS[agent].command))) return { status: "", saying: "" };
  const status = RAW[told.state];
  return { status, saying: status === RAW_IDLE ? "" : told.message };
}

/** A window's row while its session isn't known. `told`: what its agent says of itself. */
export const windowRow = (agent: AgentId, w: AgentWindow, settings: CoreSettings, told = { status: "", saying: "" }): Session => new Session({
  sid: `${agent}:${w.pid}`, name: basename(w.cwd) || AGENTS[agent].command, cwd: w.cwd, live: true, status: told.status || RAW_IDLE, saying: told.saying, pid: w.pid, tty: w.tty,
  started: w.started, statusSince: 0, main: null, agents: [], agent, resumeId: "",
}, settings);

/** The owner of a window's tags: they last while it is open. */
export const windowOwner = (agent: AgentId, w: AgentWindow): Owner => ({ owner: `${agent}-run:${w.pid}`, durable: false });

/** The reader of an agent without one of its own: a row for each window it runs in. */
export class WindowSessions implements SessionReader {
  private readonly windows: AgentWindows;

  constructor(private readonly agent: AgentId, processes: TtyProcessTable, workingDirs: WorkingDirs, private readonly settings: CoreSettings,
    private readonly program: ProgramOf = () => null) {
    this.windows = new AgentWindows(agent, processes, workingDirs);
  }

  rescan(): void {
    this.windows.rescan();
  }

  scan(now: number): SessionScan {
    const windows = this.windows.now(now);
    return { sessions: windows.map((w) => windowRow(this.agent, w, this.settings, toldBy(this.agent, this.program(w.tty)))),
      owners: new Map(windows.map((w) => [`${this.agent}:${w.pid}`, windowOwner(this.agent, w)])) };
  }
}
