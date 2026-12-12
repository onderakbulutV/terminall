// Running git for worktrees: an argument vector, no prompts, and a time limit that stops git and everything it
// started (hooks, filters).
import { spawn } from "node:child_process";

/** A finished git command. */
export interface Ran {
  code: number;
  out: string;
  err: string;
}

/** Git was stopped because it ran past its time limit. */
export class GitTimeout extends Error {
  constructor(readonly seconds: number) {
    super(`git didn't finish within ${seconds} seconds`);
  }
}

/** Runs `git -C cwd <args>`. Rejects with GitTimeout after `timeout` seconds, and with another error when git
 *  couldn't start. `write` allows git's optional locks. Tests replace it. */
export type Runner = (args: string[], cwd: string, timeout: number, write?: boolean) => Promise<Ran>;

/** What the worktree functions need: the home folder (for "~") and, in tests, a fake git. */
export interface WorktreeDeps {
  home: string;
  run?: Runner;
}

// Variables that would point git at a different repository than the one named with -C.
const REPO_ENV = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
  "GIT_NAMESPACE", "GIT_PREFIX"];

function gitEnv(write: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of REPO_ENV) delete env[k];
  if (!write) env.GIT_OPTIONAL_LOCKS = "0";
  return env;
}

/** The real git. It runs in its own process group, so a timeout kills git and its children together. */
export const spawnGit: Runner = (args, cwd, timeout, write = false) => new Promise((resolve, reject) => {
  const child = spawn("git", ["-C", cwd, ...args], { env: gitEnv(write), stdio: ["ignore", "pipe", "pipe"], detached: true });
  let out = "", err = "", timedOut = false, settled = false;
  child.stdout.setEncoding("utf8").on("data", (s: string) => (out += s));
  child.stderr.setEncoding("utf8").on("data", (s: string) => (err += s));
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    } catch {
      // already gone
    }
  }, timeout * 1000);
  const settle = (fn: () => void) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    fn();
  };
  child.on("error", (e) => settle(() => reject(e)));
  child.on("close", (code) => settle(() => (timedOut ? reject(new GitTimeout(timeout)) : resolve({ code: code ?? -1, out, err }))));
});
