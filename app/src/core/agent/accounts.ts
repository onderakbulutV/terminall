// Whether each coding agent is signed in, asked of the agent's own command; nothing is read from its files.
import type { AccountState, AgentAccount } from "@shared/agentAccounts";
import type { Agent } from "@shared/terminal";
import { isObject, parseLine } from "../json";
import { workDir, type RunCli } from "./cli";
import type { Executables } from "./runs";

const WAIT = 15;               // seconds a status may take

const account = (agent: Agent, state: AccountState, account = "", plan = ""): AgentAccount => ({ agent, state, account, plan });

const title = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Claude Code's `auth status`: JSON saying whether it is signed in, how, as whom and on which plan. */
export function readClaude(code: number, stdout: string): AgentAccount {
  const data = parseLine(stdout.trim());
  if (!isObject(data)) return account("claude", code === 0 ? "unknown" : "signed-out");
  if (data.loggedIn !== true) return account("claude", "signed-out");
  const email = typeof data.email === "string" ? data.email : "";
  if (data.authMethod !== "claude.ai") return account("claude", "other", email);
  return account("claude", "subscription", email, typeof data.subscriptionType === "string" ? title(data.subscriptionType) : "");
}

/** Codex's `login status`: one line, "Logged in using ChatGPT" or how else. */
export function readCodex(code: number, output: string): AgentAccount {
  if (/logged in using chatgpt/i.test(output)) return account("codex", "subscription", "", "ChatGPT");
  if (/logged in/i.test(output) && !/not logged in/i.test(output)) return account("codex", "other");
  return account("codex", code === 0 && !/not logged in/i.test(output) ? "unknown" : "signed-out");
}

/** Every agent's sign-in, asked at once. */
export function agentAccounts(exe: Executables, run: RunCli, dir: string): () => Promise<AgentAccount[]> {
  return async () => {
    const cwd = workDir(dir);
    const [claude, codex] = await Promise.all([
      run([exe.claude, "auth", "status", "--json"], cwd, WAIT),
      run([exe.codex, "login", "status"], cwd, WAIT),
    ]);
    return [readClaude(claude.code, claude.stdout), readCodex(codex.code, `${codex.stdout}\n${codex.stderr}`)];
  };
}

/** The demo's made-up accounts: nothing on this Mac is asked. */
export const demoAccounts = async (): Promise<AgentAccount[]> =>
  [account("claude", "subscription", "ada@example.com", "Max"), account("codex", "signed-out")];
