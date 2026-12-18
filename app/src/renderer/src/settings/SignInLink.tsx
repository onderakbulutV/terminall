import { needsSignIn } from "@shared/agentAccounts";
import type { Agent } from "@shared/terminal";
import { signInAgent } from "./agentAccounts";

/** "Sign In…" beside an agent's error, when the error says it isn't signed in. */
export function SignInLink({ agent, text }: { agent: Agent | null | undefined; text: string }) {
  if (!agent || !needsSignIn(text)) return null;
  return <button type="button" onClick={() => signInAgent(agent)} className="ml-2 cursor-pointer text-accent hover:underline">Sign In…</button>;
}
