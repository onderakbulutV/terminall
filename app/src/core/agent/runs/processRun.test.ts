// A run's process life with real processes: small Node scripts stand in for the agents.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isObject, parseLine, type Json } from "../../json";
import { RunError, systemMessage } from "./errors";
import { message, finished, type EventSink, type RunEvent } from "./events";
import { below, descendants, type ProcessTable } from "./processes";
import { ProcessRun, TIMING, type RunSystem, type Timing } from "./processRun";
import { processTable, realSystem, shellWatchdog } from "./system";
import { end, isAlive, Recorder, sleep, waitUntil } from "./testing";
import { WATCHDOG } from "./watchdog";

const NODE = process.execPath;

/** Every agent process a test started: ended after each test, so a failed one leaves nothing running. */
const started: ChildProcess[] = [];

/** The real system, with every agent's command found as this Node. */
function system(over: Partial<RunSystem> = {}): RunSystem {
  const record: RunSystem["spawn"] = (command, args, options) => {
    const child = spawn(command, args, options);
    started.push(child);
    return child;
  };
  return { ...realSystem(), spawn: record, findCli: () => NODE, watchdog: () => undefined, ...over };
}

const ECHO = `
const fs = require("fs");
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.say === "hang") return;
  fs.writeSync(1, JSON.stringify({ echo: m.say }) + "\\n");
  if (m.say === "bye") process.exit(3);
});
`;

/** Echoes what it is told; finishes on "done", exits on "bye", says nothing on "hang". */
class EchoRun extends ProcessRun {
  readonly agent: string = "echo";
  binary = "node";

  argv(): string[] {
    return [NODE, "-e", ECHO];
  }

  begin(prompt: string): void {
    this.send({ say: prompt });
  }

  send(m: unknown): void {
    this.proc?.stdin?.write(JSON.stringify(m) + "\n");
  }

  async start(prompt: string): Promise<void> {
    if (!this.system.isDir(this.root)) throw new RunError(`The project folder ${this.root} doesn't exist any more.`);
    if (this.over) return;
    const [command, ...args] = this.argv();
    const child = this.spawnChild(command, args);
    if (child.pid === undefined) {
      const why = await new Promise<unknown>((resolve) => child.once("error", resolve));
      throw new RunError(`${this.binary} couldn't be started: ${systemMessage(why)}`);
    }
    createInterface({ input: child.stdout! }).on("line", (line) => {
      const m = parseLine(line);
      if (isObject(m)) this.handle(m);
    });
    try {
      this.begin(prompt);
    } catch (e) {
      await this.finish(false, "", `${this.binary} stopped right after starting: ${systemMessage(e)}`);
    }
  }

  handle(m: Json): void {
    this.onEvent(message(String(m.echo)));
    if (m.echo === "done") void this.finish(true, "the answer");
  }

  reply(): boolean {
    return false;
  }
}

/** Runs `script` with the pid file as its last argument, and writes nothing to it. */
function scripted(script: string): new (root: string, sink: EventSink, sys: RunSystem, timing?: Timing) => EchoRun {
  return class extends EchoRun {
    argv(): string[] {
      return [NODE, "-e", script, join(this.root, "child.pid")];
    }

    begin(): void {}
  };
}

const DETACHED = `
const { spawn } = require("child_process");
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" });
require("fs").writeFileSync(process.argv[process.argv.length - 1], String(child.pid));
setTimeout(() => {}, 60000);
`;
/** Starts a child in a session of its own, as Claude does with a background task. */
const DetachingRun = scripted(DETACHED);

const DETACH_THEN_EXIT = `
const { spawn } = require("child_process");
const fs = require("fs");
const file = process.argv[process.argv.length - 1];
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" });
child.unref();
fs.writeFileSync(file, String(child.pid));
setInterval(() => { if (fs.existsSync(file + ".go")) process.exit(0); }, 50);
`;
/** Starts a child in a session of its own, then exits (when told to) and leaves it running. */
const DetachThenExitRun = scripted(DETACH_THEN_EXIT);

const STUBBORN = `
process.on("SIGTERM", () => {});
require("fs").writeSync(1, JSON.stringify({ echo: "ready" }) + "\\n");
setTimeout(() => {}, 60000);
`;
const StubbornRun = scripted(STUBBORN);

const SLEEPER = "setTimeout(() => {}, 60000)";

class FailingBegin extends EchoRun {
  argv(): string[] {
    return [NODE, "-e", SLEEPER];
  }

  begin(): void {
    throw Object.assign(new Error("EPIPE: broken pipe, write"), { errno: -32, code: "EPIPE" });
  }
}

/** Records, with each Finished, whether the run's process had exited by then. */
class Watched extends Recorder {
  run: ProcessRun | null = null;
  endedFirst: boolean[] = [];
  override readonly sink: EventSink = (event: RunEvent) => {
    if (event.type === "finished") {
      const p = this.run?.proc;
      this.endedFirst.push(!p || p.exitCode !== null || p.signalCode !== null);
    }
    this.events.push(event);
  };
}

function watched(cls: typeof EchoRun, root: string, timing: Timing = TIMING) {
  const ev = new Watched();
  const run = new cls(root, ev.sink, system(), timing);
  ev.run = run;
  return { run, ev };
}

const exited = (run: ProcessRun): boolean => !!run.proc && (run.proc.exitCode !== null || run.proc.signalCode !== null);

async function childOf(root: string): Promise<number> {
  const file = join(root, "child.pid");
  await waitUntil(() => existsSync(file) && readFileSync(file, "utf8").trim());
  return Number(readFileSync(file, "utf8"));
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "terminall-run-"));
});

afterEach(() => {
  for (const child of started.splice(0)) {
    if (child.pid) end(-child.pid);                       // its whole process group
  }
});

describe("a run's process", () => {
  it("is read, and ended when the run is done", async () => {
    const ev = new Recorder();
    const run = new EchoRun(root, ev.sink, system());
    await run.start("done");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("message")).toEqual([message("done")]);
    expect(ev.of("finished")).toEqual([finished(true, "the answer", "")]);
    await waitUntil(() => exited(run));
  });

  it("that exits saying its sign-in expired says so in safe words, marked, and its processes still end", async () => {
    class SignedOut extends EchoRun {
      override readonly agent = "codex";
      override argv(): string[] {
        return [NODE, "-e", `process.stderr.write("Error: refresh token expired for ada@example.com. Run codex login\\n"); setTimeout(() => process.exit(1), 50)`];
      }
    }
    const ev = new Recorder();
    const run = new SignedOut(root, ev.sink, system());
    await run.start("hello");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")).toEqual([finished(false, "", "Codex sign-in expired. Sign in again.", [], false, "codex")]);
    await waitUntil(() => exited(run));
  });

  it("that ends early says why", async () => {
    const ev = new Recorder();
    await new EchoRun(root, ev.sink, system()).start("bye");
    await waitUntil(() => ev.of("finished").length);
    expect(ev.of("finished")[0].ok).toBe(false);
    expect(ev.of("finished")[0].error).toContain("exit code 3");
  });

  it("is ended with its whole process group, once, by stop()", async () => {
    const ev = new Recorder();
    const run = new EchoRun(root, ev.sink, system());
    await run.start("hang");
    await run.stop();
    expect(exited(run)).toBe(true);
    expect(ev.of("finished")).toEqual([finished(false, "", "Stopped.")]);
    expect(run.answer("x", true)).toBe(false);
  });


  it("that can't be started is a RunError, and starts nothing", async () => {
    const file = join(root, "not-executable");
    writeFileSync(file, "");
    class Broken extends EchoRun {
      argv(): string[] {
        return [file];
      }
    }
    const ev = new Recorder();
    const run = new Broken(root, ev.sink, system());
    await expect(run.start("x")).rejects.toThrow("node couldn't be started: Permission denied");
    expect([run.proc, ev.events]).toEqual([null, []]);
  });

  it("starts in the project folder, in a session of its own, with the agents' environment", async () => {
    const calls: [string, string[], Record<string, unknown>][] = [];
    const sys = system({
      env: () => ({ PATH: process.env.PATH ?? "", ONLY: "this" }),
      spawn: (command, args, options) => {
        calls.push([command, args, options as Record<string, unknown>]);
        const child = spawn(command, args, options);
        started.push(child);
        return child;
      },
    });
    const run = new EchoRun(root, new Recorder().sink, sys);
    run.env = { TERMINALL_PORT: "42000" };
    await run.start("hang");
    await run.stop();
    expect(calls).toHaveLength(1);
    expect(calls[0][2]).toMatchObject({ cwd: root, detached: true, env: { ONLY: "this", TERMINALL_PORT: "42000" } });
  });
});

describe("what a run started", () => {
  it("is ended by stop() even when the agent started it in a session of its own", async () => {
    const run = new DetachingRun(root, new Recorder().sink, system());
    await run.start("x");
    const child = await childOf(root);
    try {
      expect(isAlive(child)).toBe(true);
      await run.stop();                                     // resolves once it has ended too
      expect(isAlive(child)).toBe(false);
    } finally {
      end(child);
    }
  });

  it("is ended even when the agent exited first", async () => {
    const ev = new Recorder();
    const run = new DetachThenExitRun(root, ev.sink, system());
    await run.start("x");
    const child = await childOf(root);
    try {
      await waitUntil(() => run.tracked().includes(child));           // tracked while the agent runs
      writeFileSync(join(root, "child.pid.go"), "");                    // the agent exits; its child is no longer below it
      await waitUntil(() => ev.of("finished").length, 10);
      expect(isAlive(child)).toBe(false);
      expect(ev.of("finished")[0].leftover).toEqual([]);
      expect(ev.of("finished")[0].unverified).toBe(false);
    } finally {
      end(child);
    }
  });

  it("that couldn't be listed makes the cleanup unverified", async () => {
    const blind: ProcessTable = { list: async () => null, kill: processTable.kill };
    const ev = new Recorder();
    const run = new DetachingRun(root, ev.sink, system({ processes: blind }));
    await run.start("x");
    const child = await childOf(root);
    try {
      await run.stop();
      expect(ev.of("finished")[0].unverified).toBe(true);
      expect(run.unverified()).toBe(true);
      expect(exited(run)).toBe(true);
    } finally {
      end(child);
    }
  });
});

describe("listing processes", () => {
  it("never takes processes that couldn't be listed for none", async () => {
    const table = (list: ProcessTable["list"]): ProcessTable => ({ list, kill: () => undefined });
    expect(await descendants(table(async () => ({ code: 1, out: "" })), process.pid)).toBeNull();
    expect(await descendants(table(async () => ({ code: 0, out: "  " })), process.pid)).toBeNull();
    expect(await descendants(table(async () => null), process.pid)).toBeNull();
    expect(await descendants(table(async () => { throw new Error("no ps"); }), process.pid)).toBeNull();
    const out = "100 1\n200 100\n300 200\n400 1\n";
    expect((await descendants(table(async () => ({ code: 0, out })), 100))!.sort()).toEqual([200, 300]);
    expect(below(out, 400)).toEqual([]);
  });

  it("finds a real child", async () => {
    const child = spawn(NODE, ["-e", SLEEPER], { stdio: "ignore" });
    try {
      await waitUntil(() => child.pid);
      expect(await descendants(processTable, process.pid)).toContain(child.pid);
    } finally {
      child.kill("SIGKILL");
    }
  });
});

describe("the run ends after its process", () => {
  it("reports Finished only once the process has exited", async () => {
    for (const say of ["done", "hang"]) {
      const { run, ev } = watched(EchoRun, root);
      await run.start(say);
      if (say === "hang") {
        await run.stop();                                   // resolves once it has ended
        expect(exited(run)).toBe(true);
      }
      await waitUntil(() => ev.of("finished").length);
      expect(ev.endedFirst).toEqual([true]);
      expect(ev.of("finished")[0].leftover).toEqual([]);
    }
  });

  it("forces a process that ignores being asked to end before the run ends", async () => {
    const { run, ev } = watched(StubbornRun, root, { ...TIMING, stopGrace: 0.5 });
    await run.start("x");
    await waitUntil(() => ev.of("message").length);         // it ignores SIGTERM from here
    const began = performance.now();
    await run.stop();
    expect(performance.now() - began).toBeGreaterThanOrEqual(500);    // asked, waited, then forced
    expect(exited(run)).toBe(true);
    expect(ev.endedFirst).toEqual([true]);
    expect(run.leftover()).toEqual([]);
  });

  it("ends once when the process ends and stop() is called at the same moment", async () => {
    for (let i = 0; i < 5; i++) {
      const ev = new Recorder();
      const run = new EchoRun(root, ev.sink, system());
      await run.start("bye");                               // it exits by itself right away
      await Promise.all([run.stop(), run.stop()]);
      await waitUntil(() => ev.of("finished").length);
      await sleep(0.05);
      expect(ev.of("finished")).toHaveLength(1);
    }
  });

  it("ends a process that fails right after starting before the run ends", async () => {
    const { run, ev } = watched(FailingBegin, root);
    await run.start("x");                                   // no RunError: it ends like any run
    expect(ev.endedFirst).toEqual([true]);
    expect(ev.of("finished")[0].error).toBe("node stopped right after starting: Broken pipe");
  });

  it("starts nothing when stopped before it starts", async () => {
    const ev = new Recorder();
    const run = new EchoRun(root, ev.sink, system());
    await run.stop();
    await run.start("hang");
    expect(run.proc).toBeNull();
    expect(ev.of("finished")).toEqual([finished(false, "", "Stopped.")]);
  });
});

describe("the watchdog", () => {
  it("ends a run's processes, and what they started, when terminALL ends without stopping it", async () => {
    // a stand-in for terminALL: it starts a run's process and the watchdog terminALL ships, then dies without stopping it
    const child = `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(SLEEPER)}], { detached: true, stdio: "ignore" }).pid`;
    const parent = `
      const { spawn } = require("child_process");
      const run = spawn(process.execPath, ["-e", ${JSON.stringify(`console.log(${child}); setTimeout(() => {}, 60000);`)}], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
      const launch = ${shellWatchdog.toString()};
      run.stdout.on("data", (d) => { launch(${JSON.stringify(WATCHDOG)}, run.pid); console.log(run.pid + " " + String(d).trim()); });
      setTimeout(() => {}, 60000);`;
    const source = parent.replace(/__vite_ssr_import_\d+__\.spawn|\(0,\s*spawn\)/g, "spawn");
    const terminall: ChildProcess = spawn(NODE, ["-e", source], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    terminall.stdout!.on("data", (chunk: Buffer) => (out += chunk.toString()));
    await waitUntil(() => out.includes("\n"));
    const [pid, started] = out.trim().split(" ").map(Number) as [number, number];
    try {
      await sleep(2.5);                         // it looked at least once and left them alone
      expect([isAlive(pid), isAlive(started)]).toEqual([true, true]);
      terminall.kill("SIGKILL");
      await waitUntil(() => !isAlive(pid) && !isAlive(started), 8);
    } finally {
      end(pid);
      end(started);
      terminall.kill("SIGKILL");
    }
  }, 20_000);
});
