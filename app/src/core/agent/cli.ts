// Running the official `claude` and `codex` command-line tools for drafting, signed in with the user's own
// plan: no API key (API credentials in the environment are removed, see cliEnv). Each run is non-interactive,
// keeps no session, and works in an empty folder whose path holds no user name.
import { AGENTS, type AgentId } from "@shared/agents";
import { spawn } from "node:child_process";
import { accessSync, constants, mkdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { needsSignIn, signInMessage, SIGN_IN_LABELS } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { ProviderError } from "./plan";
import { saysLimit } from "./planLimit";

export const CLI_TIMEOUT = 240;                 // seconds
export const CLI_DIRS = ["~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "~/.grok/bin"];
/** What the drafting commands may read from the environment to bill an API account instead of the plan, or to
 *  reach another host: removed, so "your plan" stays true whatever the shell exported. */
export const CLI_ENV_DROP = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY", "XAI_API_KEY",
  "XAI_BASE_URL", "GROK_API_KEY", "GROK_BASE_URL"];

/** The result of one run: exit code (124: timed out, 127: couldn't start), standard output and error. */
export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a command (args[0] is the program) in `cwd`, giving up after `timeout` seconds. */
export type RunCli = (args: string[], cwd: string, timeout: number) => Promise<CliResult>;

/** What the command-line providers need: how to run a tool, how to find one, and the drafts folder. */
export interface CliTools {
  run: RunCli;
  find: (name: string) => string | null;
  draftsDir: string;
}

/** The drafts folder in a temporary folder (no user name in its path). */
export const draftsDir = (tmp: string): string => join(tmp, "terminall-agent-drafts");

/** The drafts folder, made when it doesn't exist yet. */
export function workDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The path with its links resolved, as far as it exists (Python's os.path.realpath). */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(real(parent), basename(path));
  }
}

/** Whether a session runs in the drafts folder: a draft in progress, not one of the user's sessions. */
export function isDraftDir(path: string | null | undefined, dir: string): boolean {
  if (!path) return false;
  const inside = relative(real(dir), real(path));
  return inside === "" || (!inside.startsWith("..") && !inside.startsWith("/"));
}

/** The environment without the API credentials and hosts in CLI_ENV_DROP. */
export function cliEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && !CLI_ENV_DROP.includes(k)) out[k] = v;
  return out;
}

/** Whether a path is a file this process may run. */
export function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Every copy of the tool on PATH, then in the folders its installers use (a Finder-launched app has a short PATH). */
export function findClis(name: string, path: string, home: string, canRun: (p: string) => boolean = isExecutable): string[] {
  const dirs = [...path.split(":").filter(Boolean), ...CLI_DIRS.map((dir) => (dir.startsWith("~/") ? join(home, dir.slice(2)) : dir))];
  return [...new Set(dirs.map((dir) => join(dir, name)))].filter((p) => canRun(p));
}

/** The first of them. */
export const findCli = (name: string, path: string, home: string, canRun: (p: string) => boolean = isExecutable): string | null =>
  findClis(name, path, home, canRun)[0] ?? null;

/** Where the user's own copy of an agent terminALL doesn't install is, or where its installer will put it: one installed
 *  while terminALL runs is used at once. */
export const ownPath = (agent: AgentId, path: string, home: string): string =>
  findCli(AGENTS[agent].command, path, home) ?? (AGENTS[agent].home ? join(home, AGENTS[agent].home) : "");

/** A RunCli that starts real processes, with no standard input and the environment `env`. */
export function spawnCli(env: Record<string, string>): RunCli {
  return (args, cwd, timeout) => new Promise((resolve) => {
    let stdout = "", stderr = "", timedOut = false;
    const child = spawn(args[0], args.slice(1), { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout * 1000);
    child.stdout.setEncoding("utf8").on("data", (s: string) => (stdout += s));
    child.stderr.setEncoding("utf8").on("data", (s: string) => (stderr += s));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: 127, stdout: "", stderr: e.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(timedOut ? { code: 124, stdout: "", stderr: "timed out" } : { code: code ?? 1, stdout, stderr });
    });
  });
}

/** "v2.1.333", "installed" when the version can't be read, or null when the tool isn't there or doesn't run. */
export async function cliVersion(name: string, tools: CliTools): Promise<string | null> {
  const path = tools.find(name);
  if (!path) return null;
  const { code, stdout } = await tools.run([path, "--version"], workDir(tools.draftsDir), 10);
  if (code !== 0 || !stdout.trim()) return null;
  const found = /\d+\.\d+(?:\.\d+)?/.exec(stdout);
  return found ? "v" + found[0] : "installed";
}

/** A safe message for a failed run (never the tool's output: it may repeat the request). */
export function cliProblem(provider: ModelProvider, code: number, text: string): string {
  const tool = SIGN_IN_LABELS[provider];
  const low = (text || "").toLowerCase();
  if (code === 124) return `${tool} took longer than ${Math.floor(CLI_TIMEOUT / 60)} minutes — try again, or make the request smaller.`;
  if (needsSignIn(text || "")) return signInMessage(provider);
  if (saysLimit(text || "") || low.includes("usage limit") || low.includes("rate limit") || low.includes("limit reached")) {
    return `Your ${tool} plan's usage limit is reached — try again after it resets.`;
  }
  return `${tool} couldn't answer (exit code ${code}).`;
}

/** A failed run as a ProviderError: cliProblem's message, marked when the agent's sign-in is needed. */
export function cliError(provider: ModelProvider, code: number, text: string): ProviderError {
  const signIn = code !== 124 && needsSignIn(text || "");
  return new ProviderError(cliProblem(provider, code, text), signIn ? provider : undefined, code !== 124 && !signIn && saysLimit(text || ""));
}
