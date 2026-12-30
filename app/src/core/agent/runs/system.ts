// The real system behind background runs: Node's child processes, ps, signals and the file system.
import { execFile, spawn } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { cliEnv, findCli } from "../cli";
import type { Listing, ProcessTable } from "./processes";
import type { RunSystem } from "./processRun";
import type { WatchdogLauncher } from "./watchdog";

const PS_TIMEOUT = 5_000;      // ms a ps listing may take

export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The processes as `ps -axo pid=,ppid=` lists them. */
export const processTable: ProcessTable = {
  list: () => new Promise<Listing | null>((resolve) => {
    execFile("/bin/ps", ["-axo", "pid=,ppid="], { timeout: PS_TIMEOUT, encoding: "utf8" }, (error, stdout) => {
      if (error && typeof error.code !== "number") resolve(null);     // it couldn't run, or took too long
      else resolve({ code: error ? Number(error.code) : 0, out: stdout });
    });
  }),
  kill: (pid, signal) => {
    process.kill(pid, signal);
  },
};

/** Runs the watchdog with macOS's own shell. Its own session, so it outlives terminALL's process group; unref'd, so
 *  terminALL never waits on it. */
export const shellWatchdog: WatchdogLauncher = (source, pid) => {
  const child = spawn("/bin/sh", ["-c", source, "terminall-watchdog", String(pid), String(process.pid)],
    { detached: true, stdio: "ignore", cwd: "/", env: {} });
  child.on("error", () => undefined);
  child.unref();
};

/** The real system for background runs. env: the environment the agents' commands start from. */
export function realSystem(env: Record<string, string | undefined> = process.env, home = homedir()): RunSystem {
  return {
    spawn,
    findCli: (name) => findCli(name, env.PATH ?? "", home),
    env: () => cliEnv(env),
    isDir,
    processes: processTable,
    watchdog: shellWatchdog,
    home,
  };
}
