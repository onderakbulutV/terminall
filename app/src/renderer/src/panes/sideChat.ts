// What the side panel's two chat buttons do (DOM-free, tested in node). The chat button follows the Claude Code or
// Codex session running in the middle's terminal as a chat; the new-chat button starts a chat of its own, in the
// folder of what the middle shows (else its workspace's first folder, else the home folder).
import type { Workspace } from "@shared/workspaces";
import type { Tab } from "../store/tabs";

export type SideChat =
  | { kind: "follow"; terminal: string; sid: string; name: string }
  | { kind: "none"; why: string };

/** The chat for `tab`, the middle's tab, when `session` runs in it. */
export function sideChatFor(tab: Tab | undefined, session: { sid: string; name: string } | undefined): SideChat {
  if (!tab || tab.kind !== "terminal") return { kind: "none", why: "Current session chat: open a terminal running Claude Code or Codex" };
  if (session) return { kind: "follow", terminal: tab.id, sid: session.sid, name: session.name };
  return { kind: "none", why: "Current session chat: no Claude Code or Codex session in this terminal" };
}

/** Where a new chat of its own starts: the folder of the middle's tab (`tabFolder`: a terminal's or a chat's), else
 *  its workspace's first folder, else the first workspace's, else the home folder; and the workspace it belongs to. */
export function newChatPlace(tab: Tab | undefined, tabFolder: string | undefined, workspaces: Workspace[], home: string):
  { cwd: string; workspace?: string } {
  const own = tab?.workspace ? workspaces.find((w) => w.id === tab.workspace) : undefined;
  const workspace = own ?? (tabFolder ? undefined : workspaces[0]);
  return { cwd: tabFolder || workspace?.folders[0] || home, workspace: (own ?? workspace)?.id };
}
