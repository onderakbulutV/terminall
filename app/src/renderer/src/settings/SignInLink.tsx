import type { SignInNeeded } from "@shared/agentAccounts";
import { saysNotInstalled } from "@shared/agentInstalls";
import type { ModelProvider } from "@shared/agentModels";
import { signInAgent } from "./agentAccounts";
import { openSettings } from "./openSettings";
import { signInTarget } from "./signInTarget";

const LINK = "ml-2 cursor-pointer text-accent hover:underline";

/** "Sign In…" beside an agent's error: for the agent `signIn` names, else when the error's text says it isn't signed in.
 *  "Install…" when it says the agent isn't installed. */
export function SignInLink({ agent, text = "", signIn = null }: {
  agent?: ModelProvider | null; text?: string; signIn?: SignInNeeded | null;
}) {
  if (saysNotInstalled(text)) return <button type="button" onClick={() => openSettings("coding-agents")} className={LINK}>Install…</button>;
  const who = signInTarget(signIn, agent, text);
  if (!who) return null;
  return <button type="button" onClick={() => signInAgent(who)} className={LINK}>Sign In…</button>;
}
