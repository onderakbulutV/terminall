// What the sidebar lists: each workspace with the terminals opened from it (a terminal running Claude Code or Codex
// shows as that session), then the app's other terminals. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";

export type SidebarItem =
  /** A terminal running a Claude Code or Codex session: shown as the session. */
  | { kind: "session"; key: string; tabId: string; row: SessionRow }
  /** A terminal with no session in it (yet). */
  | { kind: "terminal"; key: string; tabId: string; name: string };

export interface SidebarGroup {
  /** The workspace; null for the terminals opened from none. */
  workspace: Workspace | null;
  items: SidebarItem[];
}

export interface TerminalInfo {
  id: string;
  name: string;
  /** The workspace it was opened from, if any. */
  workspace?: string;
}

/** The app's terminals by the workspace they were opened from, each shown as the session it runs when it runs one. */
export function sidebarGroups(workspaces: Workspace[], rows: SessionRow[], terminals: TerminalInfo[]): SidebarGroup[] {
  const known = new Set(workspaces.map((w) => w.id));
  const sessionIn = new Map(rows.filter((r) => r.live && r.terminal).map((r) => [r.terminal!, r]));
  const item = (t: TerminalInfo): SidebarItem => {
    const row = sessionIn.get(t.id);
    return row ? { kind: "session", key: `t:${t.id}`, tabId: t.id, row } : { kind: "terminal", key: `t:${t.id}`, tabId: t.id, name: t.name };
  };
  const groups: SidebarGroup[] = workspaces.map((w) => ({ workspace: w, items: terminals.filter((t) => t.workspace === w.id).map(item) }));
  const loose = terminals.filter((t) => !t.workspace || !known.has(t.workspace)).map(item);
  return loose.length ? [...groups, { workspace: null, items: loose }] : groups;
}
