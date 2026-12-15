// What the side panel's chat button does for the tab in the middle (DOM-free, tested in node): a terminal with a
// Claude Code or Codex session in it follows that session as a chat; a plain terminal offers a new chat in its
// folder; anything else has nothing to chat with.
import type { Tab } from "../store/tabs";

export type SideChat =
  | { kind: "follow"; terminal: string; sid: string; name: string }
  | { kind: "new"; terminal: string; cwd: string; workspace?: string }
  | { kind: "none"; why: string };

/** The chat for `tab`, the middle's tab: `session` runs in it (when one does), `cwd` is the folder it opened in. */
export function sideChatFor(tab: Tab | undefined, session: { sid: string; name: string } | undefined, cwd: string | undefined): SideChat {
  if (!tab || tab.kind !== "terminal") return { kind: "none", why: "Show a terminal in the middle to see it as a chat here" };
  if (session) return { kind: "follow", terminal: tab.id, sid: session.sid, name: session.name };
  if (cwd) return { kind: "new", terminal: tab.id, cwd, workspace: tab.workspace };
  return { kind: "none", why: "This terminal has no folder to start a chat in" };
}
