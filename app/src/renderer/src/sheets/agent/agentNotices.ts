// What General Agent Chat and the agents tell between two dashboard states, shown as toasts. Each state carries only
// the notices since the one before, so each is shown once.
import type { AgentNotice } from "@shared/agent";
import { notify } from "../../store/toasts";

/** The toast's text: its title over its message (a notice without a message shows nothing). */
export const noticeText = (n: AgentNotice): string => (n.message ? (n.title ? `${n.title}\n${n.message}` : n.message) : "");

/** Shows each notice for its own time (at least a second and a half). */
export function showAgentNotices(notices: AgentNotice[] | undefined): void {
  for (const n of notices ?? []) {
    const text = noticeText(n);
    if (text) notify(text, n.severity, Math.max(1.5, n.timeout || 4));
  }
}
