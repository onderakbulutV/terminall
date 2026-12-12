// The real voice engine: the Swift helper (app/native/voice/main.swift), started when the first recording
// starts and kept running for the next ones. If it quits, the recording it was working on ends with a message
// and the next recording starts a new one.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { VoiceEngine, VoiceEvent } from "./engine";
import { HELPER_MISSING, HELPER_STOPPED } from "./messages";
import type { VoiceLocale } from "./options";
import { commandLine, readEvent, type HelperCommand } from "./protocol";

export const HELPER_NAME = "terminall-voice";

/** The running helper, as the engine uses it. */
export interface HelperProcess {
  send(line: string): void;
  kill(): void;
}

export interface HelperHandlers {
  line(text: string): void;
  /** It quit, or couldn't be started (`missing`: its file isn't there or can't run). Called once. */
  exit(missing: boolean): void;
}

export type SpawnHelper = (path: string, handlers: HelperHandlers) => HelperProcess;

/** Where the helper is: in the app's resources once packaged, else where scripts/build-voice.sh puts it.
 *  `appRoot`: the app/ folder (Electron's app.getAppPath() in development). */
export function helperPath(packaged: boolean, resourcesPath: string, appRoot: string): string {
  return packaged ? join(resourcesPath, HELPER_NAME) : join(appRoot, "native", "voice", "build", HELPER_NAME);
}

/** Starts the helper with a pipe each way; what it writes to stderr is dropped. */
export const spawnHelper: SpawnHelper = (path, handlers) => {
  const child = spawn(path, [], { stdio: ["pipe", "pipe", "ignore"] });
  let gone = false;
  const exit = (missing: boolean): void => {
    if (gone) return;
    gone = true;
    handlers.exit(missing);
  };
  child.on("error", (error: NodeJS.ErrnoException) => exit(error.code === "ENOENT" || error.code === "EACCES"));
  child.on("close", () => exit(false));          // after its last line was read
  child.stdin.on("error", () => {});              // it quit while being written to: "close" says so
  createInterface({ input: child.stdout }).on("line", handlers.line);
  return {
    send: (line) => {
      if (!gone) child.stdin.write(line);
    },
    kill: () => {
      child.kill();
    },
  };
};

export class HelperEngine implements VoiceEngine {
  private process: HelperProcess | null = null;
  private running = "";                           // the recording the helper is working on
  private closed = false;
  private listeners: ((event: VoiceEvent) => void)[] = [];

  constructor(private readonly path: string, private readonly spawnFn: SpawnHelper = spawnHelper) {}

  onEvent(listener: (event: VoiceEvent) => void): void {
    this.listeners.push(listener);
  }

  start(id: string, locale: VoiceLocale): void {
    if (this.closed) return;
    this.running = id;
    this.helper().send(commandLine({ command: "start", id, locale }));
  }

  stop(id: string): void {
    this.send({ command: "stop", id });
  }

  cancel(id: string): void {
    if (id === this.running) this.running = "";
    this.send({ command: "cancel", id });
  }

  /** Quits the helper (closing its stdin would too; killing it doesn't wait for a stuck one). */
  close(): void {
    this.closed = true;
    this.running = "";
    this.process?.kill();
    this.process = null;
  }

  /** Commands about a recording go only to a helper already running: a new one wouldn't know it. */
  private send(command: HelperCommand): void {
    this.process?.send(commandLine(command));
  }

  private helper(): HelperProcess {
    if (!this.process) {
      const child: HelperProcess = this.spawnFn(this.path, {
        line: (text) => this.heard(text),
        exit: (missing) => this.quit(child, missing),
      });
      this.process = child;
    }
    return this.process;
  }

  private heard(line: string): void {
    const event = readEvent(line);
    if (!event) return;
    if (event.id === this.running && ["final", "error", "refused"].includes(event.kind)) this.running = "";
    this.emit(event);
  }

  /** The helper is gone: the recording it was working on ends. */
  private quit(child: HelperProcess, missing: boolean): void {
    if (this.process === child) this.process = null;
    const id = this.running;
    this.running = "";
    if (!id || this.closed) return;
    this.emit(missing ? { id, kind: "refused", state: "unavailable", message: HELPER_MISSING }
      : { id, kind: "error", message: HELPER_STOPPED });
  }

  private emit(event: VoiceEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
