import type { ModelProvider } from "./agentModels";
import type { Agent } from "./terminal";

/** How an agent is signed in: with the user's subscription, some other way (an API key), not at all, or unknown. */
export type AccountState = "subscription" | "other" | "signed-out" | "unknown";

export interface AgentAccount {
  agent: Agent;
  state: AccountState;
  /** The account's email, when the agent says. */
  account: string;
  /** The plan ("Max", "Pro", "ChatGPT"), when the agent says. */
  plan: string;
}

/** The coding agents whose sign-in can run out, by their names. */
export const SIGN_IN_LABELS: Record<ModelProvider, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok" };

/** A failure only signing in again fixes: which agent's sign-in it was, and what the window says about it. */
export interface SignInNeeded {
  kind: "sign-in-needed";
  provider: ModelProvider;
  message: string;
}

export const isSignInProvider = (v: unknown): v is ModelProvider => typeof v === "string" && Object.hasOwn(SIGN_IN_LABELS, v);

/** What the window says when an agent's sign-in has run out (never the agent's own words). */
export const signInMessage = (provider: ModelProvider): string => `${SIGN_IN_LABELS[provider]} sign-in expired. Sign in again.`;

export const signInNeeded = (provider: ModelProvider): SignInNeeded => ({ kind: "sign-in-needed", provider, message: signInMessage(provider) });

// what is about something else, even when it mentions a login or a 401: a tool's or an MCP server's own sign-in, a
// permission that was refused, or something the agent tries again by itself
const OTHER_SUBJECT = /\bmcp\b|\btool\b|permission|\bdenied\b|\bdeclined\b|forbidden|\b403\b|not allowed|retrying|will retry|retry in|reconnecting/i;

// what only a new sign-in fixes, said in so many words
const SAYS_SIGN_IN = new RegExp([
  "not logged in", "not signed in", "isn't signed in", "not authenticated", "authentication required", "authentication_failed",
  "please (?:log|sign) ?in", "(?:log|sign) ?in again", "(?:log|sign) out and (?:log|sign) in",
  "run [`'\"]?(?:claude|codex|grok)(?: auth)? login\\b", "run [`'\"]?/login\\b",
  "(?:login|session|token|sign-in|sign in|credentials?)\\b.{0,24}\\b(?:expired|revoked)",
  "(?:expired|revoked) (?:\\w+ )?(?:token|session|credentials?|login)",
  "could not be refreshed", "refresh token\\b.{0,24}\\b(?:expired|revoked|invalid|already used)",
].join("|"), "i");

// what passes by itself, or isn't about the sign-in at all
const PASSING = new RegExp([
  "rate.?limit", "\\b429\\b", "too many requests", "usage limit", "limit reached", "quota", "overloaded",
  "network", "\\beconn\\w*", "\\benotfound\\b", "\\betimedout\\b", "fetch failed", "socket hang up", "timed? ?out",
].join("|"), "i");

// what usually means the sign-in, unless something passing is the reason
const HINTS_SIGN_IN = new RegExp([
  "\\bunauthori[sz]ed\\b", "\\b401\\b", "unauthenticated", "authentication (?:failed|error)", "authentication_error",
  "invalid (?:\\w+ )?(?:token|credentials?|api key)", "(?:token|credentials?)\\b.{0,24}\\binvalid",
  "(?:failed|unable|couldn't|could not) to refresh",
].join("|"), "i");

/** Whether an agent's error says it isn't signed in, or its sign-in ran out (expired, revoked or refused): not a
 *  tool's or an MCP server's own sign-in, a refused permission, a rate limit, the network, or something retried. */
export const needsSignIn = (text: string): boolean =>
  !OTHER_SUBJECT.test(text) && (SAYS_SIGN_IN.test(text) || (!PASSING.test(text) && HINTS_SIGN_IN.test(text)));
