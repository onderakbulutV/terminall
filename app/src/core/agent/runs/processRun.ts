// A background run's process life: its own process group, what it starts tracked, and the run ended only after all of it.
import type { Fence } from "@shared/agentHost";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { constants } from "node:os";
import { isSignInProvider, needsSignIn, signInMessage } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { completeLines } from "../../files";
import { cpSlice } from "../text";
import { RunError, systemMessage } from "./errors";
import { finished, type BackgroundRun, type EventSink } from "./events";
import { strip } from "./lines";
import { alive, descendants, groupAlive, signalAll, type ProcessTable } from "./processes";
import { watch, type WatchdogLauncher } from "./watchdog";

export type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

/** Everything a run takes from the system, injected so tests can stand in for any of it. */
export interface RunSystem {
  spawn: Spawn;
  findCli: (name: string) => string | null;   // the command's path, or null when it isn't installed
  env: () => Record<string, string>;          // the environment the agent gets (cliEnv)
  isDir: (path: string) => boolean;
  processes: ProcessTable;
  watchdog: WatchdogLauncher;
  home: string;                               // the user's home folder, for short paths in what a run shows
}

/** How long a run waits while it ends and how often it looks at what it started, in seconds. */
export interface Timing {
  stopGrace: number;           // between asking the process group to end and forcing it
  killWait: number;            // a forced process gets to be gone before it counts as left over
  trackEvery: number;          // between looks at what a running agent has started
  endLooks: number;            // tries at listing what it started once more, when it is ended while it runs
}

export const TIMING: Timing = { stopGrace: 3, killWait: 1, trackEvery: 1, endLooks: 3 };

const STDERR_LINES = 20;
const STDERR_CHARS = 300;
const STDERR_SETTLE = 0.25;    // seconds the end of stderr may lag behind the process's exit

const sleep = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Whether a child process hasn't exited yet (as far as Node has been told). */
const running = (p: ChildProcess): boolean => p.exitCode === null && p.signalCode === null;

/** An exit code as Python gives it: a process ended by a signal has minus that signal's number. */
function exitCode(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return signal ? -(constants.signals[signal] ?? 0) : 0;
}

export abstract class ProcessRun implements BackgroundRun {
  abstract readonly agent: string;
  abstract readonly binary: string;           // the agent's command, as the run's messages name it

  proc: ChildProcess | null = null;
  private decided = false;                    // the outcome is decided (Finished may still be on its way)
  private stopping = false;
  private stderr: string[] = [];
  private tree: number[] = [];                // what it started, as seen while it was alive (and still alive)
  private lookFailed = false;                 // the latest listing of what it started failed
  private unsure = false;                     // ...and it ended while that was so: what it left is unknown
  private limited = false;                    // it said its plan is used up
  private signIn: ModelProvider | null = null;  // it said its sign-in is needed: kept, whatever ends it
  private wakeTracker: (() => void) | null = null;
  private reportEnded!: () => void;
  /** Resolves once Finished was reported: the processes were ended first. Never rejects. */
  private readonly ended = new Promise<void>((resolve) => (this.reportEnded = resolve));

  constructor(
    readonly root: string,
    protected readonly onEvent: EventSink,
    protected readonly system: RunSystem,
    protected readonly timing: Timing = TIMING,
  ) {}

  /** The model it runs with, for this run only ("" the agent's own default); set before start(). */
  model = "";
  /** How hard it thinks, for this run only ("" the agent's own default); set before start(). */
  effort = "";
  /** The session it continues ("" a new one): only a driver's run can. */
  resume = "";
  readOnly = false;
  fence?: Fence;
  env: Record<string, string> = {};

  // ---- for subclasses
  /** Starts the agent in `root` with this prompt. Rejects with a RunError only when no process was started. */
  abstract start(prompt: string): Promise<void>;

  abstract reply(approvalId: string, allow: boolean, why?: string): boolean;

  /** Asks the agent to end, once its processes have been looked at a last time: its input is closed. */
  protected release(): void {
    try {
      this.proc?.stdin?.end();
    } catch {
      // its input is closed already
    }
  }

  /** Starts the agent's process in `root`, in a process group of its own, and keeps it in hand from then on. Throws a
   *  RunError when it can't be started, or when the run was stopped first. */
  protected spawnChild(command: string, args: string[], env?: Record<string, string | undefined>): ChildProcess {
    if (this.decided) throw new RunError("Stopped.");
    let child: ChildProcess;
    try {
      child = this.system.spawn(command, args, {
        cwd: this.root, env: { ...(env ?? this.system.env()), ...this.env }, stdio: ["pipe", "pipe", "pipe"], detached: true,
      });
    } catch (e) {
      throw new RunError(`${this.binary} couldn't be started: ${systemMessage(e)}`);
    }
    child.on("error", () => undefined);
    if (child.pid === undefined) return child;   // it couldn't be started: Node says why a moment later, to its owner
    this.proc = child;
    this.listen(child);
    watch(child.pid, this.system.watchdog);
    void this.track();
    return child;
  }

  /** The agent said its sign-in is needed: a failed run then ends saying so, in safe words, whichever way it ends. */
  protected signedOut(): void {
    if (isSignInProvider(this.agent)) this.signIn ??= this.agent;
  }

  /** The agent said its plan is used up. */
  protected planUsedUp(): void {
    this.limited = true;
  }

  protected get awaitsSignIn(): boolean {
    return this.signIn !== null;
  }

  /** The last thing the agent said on stderr ("" when nothing). */
  protected lastWords(): string {
    return [...this.stderr].reverse().find((x) => strip(x)) ?? "";
  }

  /** The one way a run ends, whatever ended it (its answer, a failure, its process, stop()): the first outcome
   *  wins, the process and what it started are ended, and only then is it reported. Resolves once it has been;
   *  never rejects, so a caller may leave it running. */
  finish(ok: boolean, answer: string, error = ""): Promise<void> {
    if (this.decided) return this.ended;
    this.decided = true;
    this.wakeTracker?.();
    const signIn = !ok && !this.stopping && this.signIn ? this.signIn : undefined;
    this.endAndReport(ok, answer, signIn ? signInMessage(signIn) : error, signIn).catch(() => undefined);   // the sink must not throw: see EventSink
    return this.ended;
  }

  private async endAndReport(ok: boolean, answer: string, error: string, signIn?: ModelProvider): Promise<void> {
    let left: number[] = [];
    try {
      if (this.proc) left = await this.endProcess();   // without a process, Finished is reported at once
      else this.release();
    } finally {
      try {
        this.onEvent(finished(ok, answer, error, left, this.unsure, signIn, this.limited && !ok && !signIn && !this.stopping));
      } finally {
        this.reportEnded();
      }
    }
  }

  // ---- the interface
  /** Whether the run's outcome is decided (it is ending or has ended). */
  get over(): boolean {
    return this.decided;
  }

  answer(approvalId: string, allow: boolean, why?: string): boolean {
    if (this.decided) return false;
    try {
      return this.reply(approvalId, allow, why);
    } catch {
      return false;
    }
  }

  /** Only a driver's run takes words while it works (DriverRun). */
  steer(_text: string): Promise<boolean> {
    return Promise.resolve(false);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    void this.finish(false, "", "Stopped.");
    // it was ending already: wait for that instead (at most as long as ending can take, and a little more)
    const limit = this.timing.stopGrace + this.timing.killWait + 5;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.ended, new Promise<void>((resolve) => (timer = setTimeout(resolve, limit * 1000)))]);
    clearTimeout(timer);
  }

  leftover(): number[] {
    return this.proc ? this.remaining() : [];
  }

  unverified(): boolean {
    return this.unsure;
  }

  /** What the agent has started, as last seen (and still alive then). */
  tracked(): number[] {
    return [...this.tree];
  }

  // ---- the process
  /** Notices when the agent has exited (its output is read by whoever talks to it). Every stream gets an error
   *  handler: an unhandled one (a write to an agent that has exited) would take terminALL down with it. */
  private listen(child: ChildProcess): void {
    child.on("error", () => undefined);
    child.stdin?.on("error", () => undefined);
    child.stdout?.on("error", () => undefined);
    const exited = new Promise<number>((resolve) => child.once("exit", (code, signal) => resolve(exitCode(code, signal))));
    const stderrClosed = new Promise<void>((resolve) => (child.stderr ? child.stderr.once("close", resolve) : resolve()));
    if (child.stderr) eachLine(child.stderr, (line) => this.readStderr(line));
    if (child.stdout) child.stdout.once("close", () => void this.outputEnded(exited, stderrClosed));
    else void this.outputEnded(exited, stderrClosed);
  }

  /** Its output has ended: once it has exited too, a run it didn't end itself fails with why. */
  private async outputEnded(exited: Promise<number>, stderrClosed: Promise<void>): Promise<void> {
    const code = await exited;
    await Promise.race([stderrClosed, sleep(STDERR_SETTLE)]);   // its last words on stderr say why it ended
    if (this.decided) return;
    const last = this.lastWords();
    if (!this.stopping && needsSignIn(last)) this.signedOut();
    const why = this.stopping ? "Stopped." : `${this.binary} ended (exit code ${code})` + (last ? `: ${last}` : ".");
    void this.finish(false, "", why);
  }

  private readStderr(raw: Buffer): void {
    this.stderr = [...this.stderr, cpSlice(strip(raw.toString("utf8")), 0, STDERR_CHARS)].slice(-STDERR_LINES);
  }

  /** Keeps what the agent starts known while it runs: something it started in a session of its own can only be
   *  found below it, and not once the agent has exited (it is no longer below anything). */
  private async track(): Promise<void> {
    const p = this.proc;
    while (p && !this.decided && running(p)) {
      await this.look();
      if (this.decided) return;
      await new Promise<void>((resolve) => {
        const wake = (): void => {
          clearTimeout(timer);
          this.wakeTracker = null;
          resolve();
        };
        const timer = setTimeout(wake, this.timing.trackEvery * 1000);
        timer.unref();
        this.wakeTracker = wake;
      });
    }
  }

  /** Lists what the agent has started, keeping what was found before that is still alive (a child whose parent
   *  ended is no longer below the agent, but still the run's). False when the processes couldn't be listed;
   *  what was known stays. */
  private async look(): Promise<boolean> {
    const pid = this.proc?.pid;
    if (!pid) return false;
    const found = await descendants(this.system.processes, pid);
    if (found === null) {
      this.lookFailed = true;
      return false;
    }
    this.lookFailed = false;
    this.tree = [...found, ...this.tree.filter((x) => !found.includes(x) && alive(this.system.processes, x))];
    return true;
  }

  /** Ends the process and everything it started, and waits until they have: asked first (its input closed, then
   *  SIGTERM), forced after stopGrace. Returns what is still alive after that. */
  private async endProcess(): Promise<number[]> {
    const p = this.proc;
    const pid = p?.pid;
    if (!p || !pid) return [];
    // what it started in a session of its own (Claude's background tasks) isn't in its process group, and can
    // only be found while it runs: looked at once more now, or as last tracked if it has exited
    if (running(p)) {
      let seen = false;
      for (let i = 0; i < this.timing.endLooks && !seen; i++) seen = await this.look();
      if (!seen) this.unsure = true;
    } else if (this.lookFailed) {
      this.unsure = true;                    // it exited while its processes couldn't be listed
    }
    this.release();
    signalAll(this.system.processes, pid, [...this.tree], "SIGTERM");
    if (!(await this.waitGone(this.timing.stopGrace))) {
      signalAll(this.system.processes, pid, this.remaining(), "SIGKILL");
      await this.waitGone(this.timing.killWait);
    }
    return this.remaining();
  }

  /** The run's processes still alive: its own (or another in its process group) first, then the ones it started
   *  elsewhere. */
  private remaining(): number[] {
    const p = this.proc;
    const pid = p?.pid;
    if (!p || !pid) return [];
    const table = this.system.processes;
    const lead = running(p) || groupAlive(table, pid) ? [pid] : [];
    return [...lead, ...this.tree.filter((x) => alive(table, x))];
  }

  /** Waits (letting Node notice exits meanwhile) until none of its processes is left; false at the time limit. */
  private async waitGone(seconds: number): Promise<boolean> {
    const end = performance.now() + seconds * 1000;
    while (this.remaining().length) {
      if (performance.now() >= end) return false;
      await sleep(0.05);
    }
    return true;
  }
}

/** Calls `onLine` with each line a stream writes (split on newline bytes, the last one even without a newline),
 *  then `onEnd` once it has closed. */
function eachLine(stream: NodeJS.ReadableStream, onLine: (line: Buffer) => void, onEnd?: () => void): void {
  let pending = Buffer.alloc(0);
  stream.on("error", () => undefined);       // a broken pipe ends the stream: "close" still comes
  stream.on("data", (chunk: Buffer | string) => {
    pending = Buffer.concat([pending, typeof chunk === "string" ? Buffer.from(chunk) : chunk]);
    const { lines, bytes } = completeLines(pending);
    pending = pending.subarray(bytes);
    for (const line of lines) onLine(line);
  });
  stream.once("close", () => {
    if (pending.length) onLine(pending);
    pending = Buffer.alloc(0);
    onEnd?.();
  });
}
