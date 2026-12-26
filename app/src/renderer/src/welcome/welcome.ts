// Opening the first steps: by themselves for someone new, or from the search.
import type { Agent } from "@shared/terminal";
import { isSignedIn, signInAgent } from "../settings/agentAccounts";
import { useSheet } from "../store/sheet";
import { useTabs, viewId } from "../store/tabs";
import { isNewHere } from "./steps";

const KIND = "welcome";
const SEEN = "terminall.welcome.seen";
const CHECK_MS = 3000;
const WAIT_MS = 5 * 60_000;

export const openWelcome = (): void => useSheet.getState().open(KIND);
export const markWelcomeSeen = (): void => localStorage.setItem(SEEN, "yes");
const isOpen = (): boolean => useTabs.getState().tabs.some((t) => t.id === viewId(KIND));

/** Opens the first steps when there is nothing here yet; they come back at the next start until their tab is closed. */
export async function welcomeIfNew(): Promise<void> {
  if (localStorage.getItem(SEEN)) return;
  const [demo, { workspaces }, chats] = await Promise.all([window.terminall.windowState.isDemo(), window.terminall.workspaces.load(),
    window.terminall.chat.list()]);
  if (demo) return;
  if (!isNewHere({ seen: false, demo, workspaces: workspaces.length, chats: chats.length })) return markWelcomeSeen();
  openWelcome();
  const stop = useTabs.subscribe(() => {
    if (isOpen()) return;
    markWelcomeSeen();
    stop();
  });
}

/** Signs an agent in, in a terminal, and comes back to the first steps once it worked. */
export function signInAndReturn(agent: Agent): void {
  signInAgent(agent);
  const until = Date.now() + WAIT_MS;
  const timer = setInterval(() => {
    if (Date.now() > until || !isOpen()) return clearInterval(timer);
    void window.terminall.queries.query("agentAccounts", {}).then((reply) => {
      if (!reply.ok || !isSignedIn(reply.result.find((a) => a.agent === agent)) || !isOpen()) return;
      clearInterval(timer);
      useTabs.getState().select(viewId(KIND));
    });
  }, CHECK_MS);
}
