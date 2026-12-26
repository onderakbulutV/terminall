// Signing each coding agent in and out: a terminal opens here with the agent's own command (signing in finishes in
// the browser), and the sign-ins are asked again every few seconds until the change shows.
import { useEffect } from "react";
import { create } from "zustand";
import { SIGN_IN_LABELS, type AgentAccount } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { AGENTS, type Agent } from "@shared/terminal";
import { askToConfirm } from "../dialogs/confirm";
import { useReloadable } from "../git/useReload";
import { terminals } from "../terminal/sessions";
import { closeSettings } from "./settingsOpen";

const WAIT_MS = 5 * 60_000;
const CHECK_MS = 3000;
const EVERY_MS = 60_000;

const useWaiting = create<{ until: number; agent: Agent | null; expect: "in" | "out" | null }>()(() => ({ until: 0, agent: null, expect: null }));

/** Opens a terminal with the agent's own sign-in command (Grok too, which only runs in the background). */
export function signInAgent(agent: ModelProvider): void {
  closeSettings();                               // the terminal it opens is where you go on
  terminals.open({ launch: { task: `${agent}-sign-in` }, name: `Sign in to ${SIGN_IN_LABELS[agent]}` });
  if (Object.hasOwn(AGENTS, agent)) useWaiting.setState({ until: Date.now() + WAIT_MS, agent: agent as Agent, expect: "in" });
}

/** Signs an agent out after you confirm: its own sign-in, so its terminals on this Mac are signed out too. */
export async function signOutAgent(agent: Agent): Promise<void> {
  const name = AGENTS[agent];
  const yes = await askToConfirm({
    title: `Sign out of ${name}?`,
    body: `This signs ${name} out on this Mac, in terminALL and in your terminals. Its chats and runs stop working until you sign in again.`,
    confirm: "Sign Out", danger: true,
  });
  if (!yes) return;
  closeSettings();
  terminals.open({ launch: { task: `${agent}-sign-out` }, name: `Sign out of ${name}` });
  useWaiting.setState({ until: Date.now() + WAIT_MS, agent, expect: "out" });
}

export const isSignedIn = (a: AgentAccount | undefined): boolean => a !== undefined && a.state !== "signed-out" && a.state !== "unknown";

/** Each agent's sign-in: asked every minute, or every few seconds while one is signing in or out. `waiting`: the
 *  agent whose change hasn't shown yet. */
export function useAgentAccounts(): { accounts: AgentAccount[] | null; waiting: Agent | null; reload: () => void } {
  const { until, agent, expect } = useWaiting();
  const pending = until > Date.now();
  const [loaded, reload] = useReloadable("agentAccounts", {}, pending ? CHECK_MS : EVERY_MS);
  const accounts = loaded.state === "ready" ? loaded.value : null;
  const now = accounts?.find((a) => a.agent === agent);
  const done = Boolean(now && ((expect === "in" && isSignedIn(now)) || (expect === "out" && !isSignedIn(now))));
  useEffect(() => { if (done) useWaiting.setState({ until: 0, agent: null, expect: null }); }, [done]);
  return { accounts, waiting: pending && !done ? agent : null, reload };
}
