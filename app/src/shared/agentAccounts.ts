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

/** Whether an agent's error says it isn't signed in (or its sign-in expired). */
export const needsSignIn = (text: string): boolean =>
  /not logged in|please (log|sign) in|run \/login|isn't signed in|not signed in|unauthori[sz]ed|(login|session|token).{0,20}expired/i.test(text);
