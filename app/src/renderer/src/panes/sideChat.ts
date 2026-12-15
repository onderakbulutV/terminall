// What the side panel's views show (DOM-free, tested in node): the session in the middle, followed as a chat, and
// where a chat of the panel's own starts.
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import type { Tab } from "../store/tabs";

/** The Claude Code or Codex session the middle shows: the one running in its terminal, or the session its tab shows
 *  (one running elsewhere); null when it shows none. */
export function currentSession(tab: Tab | undefined, sessions: SessionRow[] | undefined): { sid: string; name: string } | null {
  if (!tab) return null;
  const row = tab.kind === "terminal" ? sessions?.find((r) => r.live && r.terminal === tab.id)
    : tab.kind === "session" && tab.sid ? sessions?.find((r) => r.sid === tab.sid) : undefined;
  return row ? { sid: row.sid, name: row.name } : null;
}

/** Why the session view is empty, for `tab` in the middle. */
export function noSessionWhy(tab: Tab | undefined): string {
  return tab?.kind === "terminal" ? "No Claude Code or Codex session runs in this terminal."
    : "Show a terminal running Claude Code or Codex in the middle to follow its session here.";
}

/** Where a chat of the panel's own starts: the folder of the middle's tab (`tabFolder`: a terminal's or a chat's),
 *  else its workspace's first folder, else the first workspace's, else the home folder; and the workspace it belongs
 *  to. */
export function newChatPlace(tab: Tab | undefined, tabFolder: string | undefined, workspaces: Workspace[], home: string):
  { cwd: string; workspace?: string } {
  const own = tab?.workspace ? workspaces.find((w) => w.id === tab.workspace) : undefined;
  const workspace = own ?? (tabFolder ? undefined : workspaces[0]);
  return { cwd: tabFolder || workspace?.folders[0] || home, workspace: (own ?? workspace)?.id };
}
