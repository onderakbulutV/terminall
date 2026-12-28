// Whether each coding agent is signed in, asked of the agent's own command; nothing is read from its files.
import { needsSignIn, signInMessage, type AccountState, type AgentAccount } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { isObject, parseLine } from "../json";
import { workDir, type RunCli } from "./cli";
import type { Executables } from "./runs";

const WAIT = 15;               // seconds a status may take
const NOT_FOUND = 127;         // the exit code of a command that isn't there

const account = (agent: ModelProvider, state: AccountState, account = "", plan = ""): AgentAccount => ({ agent, state, account, plan });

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

/** Grok's `whoami`: JSON saying whether it is signed in and as whom. A sign-in in the browser can be renewed; a key can't. */
export function readGrok(stdout: string): AgentAccount {
  const data = parseLine(stdout.trim());
  if (!isObject(data) || typeof data.isAuthenticated !== "boolean") return account("grok", "unknown");
  if (!data.isAuthenticated) return account("grok", "signed-out");
  const user = isObject(data.userInfo) ? data.userInfo : {};
  return account("grok", data.hasRefreshToken === true ? "subscription" : "other", typeof user.email === "string" ? user.email : "");
}

/** Every agent's sign-in, asked at once; Grok's only where it is installed. */
export function agentAccounts(exe: Executables, run: RunCli, dir: string): () => Promise<AgentAccount[]> {
  return async () => {
    const cwd = workDir(dir);
    const [claude, codex, grok] = await Promise.all([
      run([exe.claude, "auth", "status", "--json"], cwd, WAIT),
      run([exe.codex, "login", "status"], cwd, WAIT),
      exe.grok ? run([exe.grok, "whoami", "--format", "json"], cwd, WAIT) : null,
    ]);
    return [readClaude(claude.code, claude.stdout), readCodex(codex.code, `${codex.stdout}\n${codex.stderr}`),
      ...(grok && grok.code !== NOT_FOUND ? [readGrok(grok.stdout)] : [])];
  };
}

/** The demo's made-up accounts: nothing on this Mac is asked. */
export const demoAccounts = async (): Promise<AgentAccount[]> =>
  [account("claude", "subscription", "ada@example.com", "Max"), account("codex", "signed-out")];

/** An agent that can't start or go on until it is signed in again. The message is the safe one for the window. */
export class SignInRequired extends Error {
  override name = "SignInRequired";
  constructor(readonly provider: ModelProvider) {
    super(signInMessage(provider));
  }
}

const AUTH_RPC = -32000;       // the Agent Client Protocol's "authentication required"

/** Whether an agent's error (its words, an RPC error with its code and data, an SDK message, a turn's error) says
 *  its sign-in is needed: by its code or status first, else by its words (needsSignIn). Something it will retry is
 *  not. Only ever given what came on an error channel, never a reply or a tool's output. */
export function authFailure(error: unknown, depth = 0): boolean {
  if (error instanceof SignInRequired) return true;
  if (typeof error === "string") return needsSignIn(error);
  if (typeof error !== "object" || error === null || depth > 3) return false;
  const e = error as Record<string, unknown>;
  if (e.willRetry === true || e.subtype === "api_retry") return false;
  if (e.error === "authentication_failed" || e.type === "authentication_error") return true;
  const info = e.codexErrorInfo;
  if (info === "unauthorized" || (typeof info === "object" && info !== null && "unauthorized" in info)) return true;
  if ([e.httpStatusCode, e.statusCode, e.status, e.error_status].includes(401)) return true;
  const message = typeof e.message === "string" ? e.message : "";
  if (e.code === AUTH_RPC && /auth/i.test(message)) return true;
  if (needsSignIn(message)) return true;
  const infoParts = typeof info === "object" && info !== null ? Object.values(info) : [];   // { httpConnectionFailed: {...} }
  return [e.error, e.data, info, ...infoParts, e.additionalDetails, e.cause].some((inner) => inner !== error && typeof inner === "object"
    && inner !== null && authFailure(inner, depth + 1)) || (typeof e.error === "string" && needsSignIn(e.error));
}

