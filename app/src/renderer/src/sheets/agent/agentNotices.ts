// What the agents tell between two dashboard states, shown as toasts. Each state carries only
// the notices since the one before, so each is shown once.
import type { AgentNotice } from "@shared/agent";
import { tell } from "../../feedback/feedback";

export const SIGN_IN_WHERE = "Use Sign In… in Settings › Coding Agents.";

/** The toast's text: its title over its message (a notice without a message shows nothing). */
export const noticeText = (n: AgentNotice): string => (n.message ? (n.title ? `${n.title}\n${n.message}` : n.message) : "");

/** Shows each notice for its own time (at least a second and a half). */
export function showAgentNotices(notices: AgentNotice[] | undefined): void {
  for (const n of notices ?? []) {
    if (n.signIn) {                                // the window's own words, with where to sign in again
      tell("warning", n.signIn.message, SIGN_IN_WHERE);
      continue;
    }
    const text = noticeText(n);
    if (text) tell(n.severity, text);
  }
}
