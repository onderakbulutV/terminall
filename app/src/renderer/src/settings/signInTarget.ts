import { needsSignIn, type SignInNeeded } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";

/** The agent to sign in again: the one the core marked, else `agent` when the error's text says it isn't signed in. */
export function signInTarget(signIn: SignInNeeded | null | undefined, agent: ModelProvider | null | undefined,
  text: string): ModelProvider | null {
  if (signIn) return signIn.provider;
  return agent && needsSignIn(text) ? agent : null;
}
