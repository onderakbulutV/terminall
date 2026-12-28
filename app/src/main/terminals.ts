import { AGENTS, isAgentId, type AgentId } from "@shared/agents";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { agentCommand, RESUME_ID, TASKS, taskCommand, type Launch, type Task, type TerminalSize } from "@shared/terminal";
import type { ShellProcess } from "../core/terminalLinks";

/** The part of a pseudo-terminal the service uses (node-pty's IPty has it). */
export interface Pty {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number }) => void): unknown;
}

/** Starts a shell at `size`, in `cwd` (the home folder when it has none). */
export type SpawnPty = (size: TerminalSize, cwd?: string) => Pty;

export interface TerminalEvents {
  data(id: string, data: string): void;
  exit(id: string, exitCode: number): void;
  /** A terminal opened or ended. */
  changed(): void;
}

/** Something that keeps a copy of each terminal's screen (the dashboard reads questions from it). */
export interface TerminalMirror {
  /** `answer`: writes back to the terminal's program. */
  open(id: string, size: TerminalSize, answer: (data: string) => void): void;
  write(id: string, data: string): void;
  resize(id: string, size: TerminalSize): void;
  close(id: string): void;
}

const NO_MIRROR: TerminalMirror = { open() {}, write() {}, resize() {}, close() {} };


const ID = /^[A-Za-z0-9-]{1,64}$/;

/** Each agent as it is found on PATH. */
const COMMANDS = Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => [id, a.command])) as Record<AgentId, string>;

/** Keeps the open terminals by id: opens, writes, resizes and closes them, and reports their output. */
export class TerminalService {
  private readonly terminals = new Map<string, Pty>();
  /** Output not handed on yet, by terminal: gathered for `batchMs` (a build or a long `cat` writes thousands of
   *  small pieces), then handed on as one. */
  private readonly pending = new Map<string, { data: string[]; timer: ReturnType<typeof setTimeout> }>();

  constructor(
    private readonly spawn: SpawnPty,
    private readonly events: TerminalEvents,
    private readonly mirror: TerminalMirror = NO_MIRROR,
    private readonly batchMs = 0,
    /** What a task types into its terminal. */
    private readonly taskText: (task: Task) => string = (task) => taskCommand(task, COMMANDS),
  ) {}

  /** Opens a shell; with an agent, it starts it there (as if typed, so its tab stays a shell after it quits). */
  open(id: string, size: TerminalSize, launch: Launch = {}): void {
    if (!ID.test(id)) throw new Error("A terminal id is letters, digits and dashes.");
    if (this.terminals.has(id)) throw new Error(`Terminal ${id} is already open.`);
    const pty = this.spawn(validSize(size), launch.cwd);
    this.terminals.set(id, pty);
    this.mirror.open(id, validSize(size), (data) => { if (this.terminals.get(id) === pty) pty.write(data); });
    pty.onData((data) => {
      if (this.batchMs <= 0) {
        this.mirror.write(id, data);
        this.events.data(id, data);
        return;
      }
      const waiting = this.pending.get(id);
      if (waiting) waiting.data.push(data);
      else this.pending.set(id, { data: [data], timer: setTimeout(() => this.flush(id), this.batchMs) });
    });
    pty.onExit(({ exitCode }) => {
      this.flush(id);                          // the last output goes before the end
      if (this.terminals.get(id) === pty) {
        this.terminals.delete(id);
        this.mirror.close(id);
      }
      this.events.exit(id, exitCode);
      this.events.changed();
    });
    this.events.changed();
    if (launch.agent) pty.write(`${agentCommand(launch.agent, launch.resume)}\r`);
    else if (launch.task) pty.write(`${this.taskText(launch.task)}\r`);
  }

  write(id: string, data: string): void {
    this.terminals.get(id)?.write(data);
  }

  resize(id: string, size: TerminalSize): void {
    const { cols, rows } = validSize(size);
    const pty = this.terminals.get(id);
    if (!pty) return;
    pty.resize(cols, rows);
    this.mirror.resize(id, { cols, rows });
  }

  /** Hands on a terminal's gathered output. */
  private flush(id: string): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.pending.delete(id);
    const data = waiting.data.join("");
    this.mirror.write(id, data);
    this.events.data(id, data);
  }

  close(id: string): void {
    const waiting = this.pending.get(id);
    if (waiting) { clearTimeout(waiting.timer); this.pending.delete(id); }
    const pty = this.terminals.get(id);
    this.terminals.delete(id);
    this.mirror.close(id);
    pty?.kill();
    if (pty) this.events.changed();
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) this.close(id);
  }

  /** Each open terminal's shell process (what the dashboard matches sessions against). */
  shells(): ShellProcess[] {
    return [...this.terminals].map(([id, pty]) => ({ id, pid: pty.pid }));
  }

  get count(): number {
    return this.terminals.size;
  }
}

/** A launch the app can do, whatever the window sent: an existing absolute folder, a known agent, a session id to
 *  continue that is only letters, digits and dashes (it is typed into the shell), or one of terminALL's own jobs. */
export function validLaunch(launch: unknown): Launch {
  const l = (typeof launch === "object" && launch !== null ? launch : {}) as Record<string, unknown>;
  const cwd = typeof l.cwd === "string" && isAbsolute(l.cwd) && isFolder(l.cwd) ? l.cwd : undefined;
  const agent = isAgentId(l.agent) ? l.agent : undefined;
  const resume = agent && typeof l.resume === "string" && RESUME_ID.test(l.resume) ? l.resume : undefined;
  const task = !agent && typeof l.task === "string" && Object.hasOwn(TASKS, l.task) ? (l.task as Task) : undefined;
  if (task) return { cwd, task };
  return resume ? { cwd, agent, resume } : { cwd, agent };
}

function isFolder(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A size a terminal can take: whole numbers from 1 to 1000, whatever the window sent. */
export function validSize(size: TerminalSize): TerminalSize {
  const clamp = (n: number) => Math.min(1000, Math.max(1, Math.floor(Number(n)) || 1));
  return { cols: clamp(size.cols), rows: clamp(size.rows) };
}
