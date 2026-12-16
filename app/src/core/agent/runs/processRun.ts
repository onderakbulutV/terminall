// A background run over a child process that talks JSON lines on its stdin and stdout. Subclasses say how to start
// the agent (argv, begin) and translate its messages (handle, reply). The child gets its own process group, so
// stop() ends whatever it started too; stderr is drained so a chatty agent never blocks.
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { constants } from "node:os";
import { completeLines } from "../../files";
import { isObject, parseLine, type Json } from "../../json";
import { cpSlice } from "../text";
import { RunError, systemMessage } from "./errors";
import { activity, finished, type BackgroundRun, type EventSink } from "./events";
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
  abstract readonly binary: string;           // the command to look for (findCli)

  proc: ChildProcess | null = null;
  private decided = false;                    // the outcome is decided (Finished may still be on its way)
  private stopping = false;
  private stderr: string[] = [];
  private tree: number[] = [];                // what it started, as seen while it was alive (and still alive)
  private lookFailed = false;                 // the latest listing of what it started failed
  private unsure = false;                     // ...and it ended while that was so: what it left is unknown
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

  // ---- for subclasses
  /** The command line that starts the agent (the first item is the command). */
  abstract argv(binary: string): string[];

  /** The first messages, written right after the process starts. */
  abstract begin(prompt: string): void;

  /** One message from the agent, turned into events. */
  abstract handle(message: Json): void;

  abstract reply(approvalId: string, allow: boolean): boolean;

  /** Writes one message to the agent (nothing once its input is closed). */
  send(message: unknown): void {
    const stdin = this.proc?.stdin;
    if (stdin && stdin.writable && !stdin.destroyed) stdin.write(JSON.stringify(message) + "\n");
  }

  /** The one way a run ends, whatever ended it (its answer, a failure, its process, stop()): the first outcome
   *  wins, the process and what it started are ended, and only then is it reported. Resolves once it has been;
   *  never rejects, so a caller may leave it running. */
  finish(ok: boolean, answer: string, error = ""): Promise<void> {
    if (this.decided) return this.ended;
    this.decided = true;
    this.wakeTracker?.();
    this.endAndReport(ok, answer, error).catch(() => undefined);   // the sink must not throw: see EventSink
    return this.ended;
  }

  private async endAndReport(ok: boolean, answer: string, error: string): Promise<void> {
    let left: number[] = [];
    try {
      if (this.proc) left = await this.endProcess();   // without a process, Finished is reported at once
    } finally {
      try {
        this.onEvent(finished(ok, answer, error, left, this.unsure));
      } finally {
        this.reportEnded();
      }
    }
  }

  // ---- the interface
  async start(prompt: string): Promise<void> {
    const binary = this.system.findCli(this.binary);
    if (!binary) throw new RunError(`${this.binary} isn't installed (or isn't on PATH), so it can't run in the background.`);
    if (!this.system.isDir(this.root)) throw new RunError(`The project folder ${this.root} doesn't exist any more.`);
    if (this.decided) return;                 // stopped before it started: nothing to start
    const child = this.spawn(binary);
    if (child.pid === undefined) {            // it couldn't be started: Node says why a moment later
      const why = await new Promise<unknown>((resolve) => child.once("error", resolve));
      throw new RunError(`${this.binary} couldn't be started: ${systemMessage(why)}`);
    }
    this.proc = child;
    this.listen(child);
    watch(child.pid, this.system.watchdog);
    void this.track();
    try {
      this.begin(prompt);
    } catch (e) {
      // it runs already: it ends like any run, so its folder is free only once it has
      await this.finish(false, "", `${this.binary} stopped right after starting: ${systemMessage(e)}`);
    }
  }

  answer(approvalId: string, allow: boolean): boolean {
    if (this.decided) return false;
    try {
      return this.reply(approvalId, allow);
    } catch {
      return false;
    }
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
  private spawn(binary: string): ChildProcess {
    const [command, ...args] = this.argv(binary);
    try {
      return this.system.spawn(command, args, {
        cwd: this.root, env: this.system.env(), stdio: ["pipe", "pipe", "pipe"], detached: true,
      });
    } catch (e) {
      throw new RunError(`${this.binary} couldn't be started: ${systemMessage(e)}`);
    }
  }

  /** Reads the agent's output and notices when it has exited. Every stream gets an error handler: an
   *  unhandled one (a write to an agent that has exited) would take terminALL down with it. */
  private listen(child: ChildProcess): void {
    child.on("error", () => undefined);
    child.stdin?.on("error", () => undefined);
    const exited = new Promise<number>((resolve) => child.once("exit", (code, signal) => resolve(exitCode(code, signal))));
    const stderrClosed = new Promise<void>((resolve) => (child.stderr ? child.stderr.once("close", resolve) : resolve()));
    if (child.stderr) eachLine(child.stderr, (line) => this.readStderr(line));
    if (child.stdout) {
      eachLine(child.stdout, (line) => this.readLine(line), () => void this.outputEnded(exited, stderrClosed));
    } else {
      void this.outputEnded(exited, stderrClosed);
    }
  }

  /** Its output has ended: once it has exited too, a run it didn't end itself fails with why. */
  private async outputEnded(exited: Promise<number>, stderrClosed: Promise<void>): Promise<void> {
    const code = await exited;
    await Promise.race([stderrClosed, sleep(STDERR_SETTLE)]);   // its last words on stderr say why it ended
    if (this.decided) return;
    const last = [...this.stderr].reverse().find((x) => strip(x)) ?? "";
    const why = this.stopping ? "Stopped." : `${this.binary} ended (exit code ${code})` + (last ? `: ${last}` : ".");
    void this.finish(false, "", why);
  }

  private readLine(raw: Buffer): void {
    const line = strip(raw.toString("utf8"));
    if (!line) return;
    const message = parseLine(line);
    if (!isObject(message)) return;          // not a protocol line (a stray print): skip it
    try {
      this.handle(message);
    } catch (e) {                            // one odd message must not lose the run
      const kind = e instanceof Error ? e.name : typeof e;
      this.onEvent(activity(`(couldn't read a message from ${this.binary}: ${kind})`));
    }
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
    try {
      p.stdin?.end();
    } catch {
      // its input is closed already
    }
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
