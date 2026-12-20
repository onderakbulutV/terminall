import type { SignInNeeded } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { signInAgent } from "./agentAccounts";
import { signInTarget } from "./signInTarget";

/** "Sign In…" beside an agent's error: for the agent `signIn` names, else when the error's text says it isn't signed in. */
export function SignInLink({ agent, text = "", signIn = null }: {
  agent?: ModelProvider | null; text?: string; signIn?: SignInNeeded | null;
}) {
  const who = signInTarget(signIn, agent, text);
  if (!who) return null;
  return <button type="button" onClick={() => signInAgent(who)} className="ml-2 cursor-pointer text-accent hover:underline">Sign In…</button>;
}
