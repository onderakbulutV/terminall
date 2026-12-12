// Running read-only git queries: no prompts, no optional locks, and a time limit.
import { spawnSync } from "node:child_process";

const TIMEOUT_MS = 4000;
const MAX_OUTPUT = 64 * 1024 * 1024;

/** A finished git command: whether it exited 0, and what it wrote to stdout. */
export interface GitResult {
  ok: boolean;
  out: string;
}

/** Runs `git -C root <args>` (with `stdin` fed to it). Tests replace it to make one command fail. */
export type Git = (root: string, args: string[], stdin?: string) => GitResult;

/** The real git, read-only and bounded. A failure to start or a timeout reads as `{ok: false, out: ""}`. */
export const readGit: Git = (root, args, stdin) => {
  const r = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    input: stdin,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: TIMEOUT_MS,
    killSignal: "SIGKILL",
    maxBuffer: MAX_OUTPUT,
  });
  if (r.error) return { ok: false, out: "" };
  return { ok: r.status === 0, out: r.stdout ?? "" };
};

/** What a read-only git query printed, whatever its exit code ("" when it couldn't run). */
export function runGit(root: string, ...args: string[]): string {
  return readGit(root, args).out;
}
