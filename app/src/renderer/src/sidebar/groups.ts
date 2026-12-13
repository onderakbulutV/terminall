// What the sidebar lists: each workspace with the sessions in its folders (those running in the app's terminals and
// those running elsewhere, in Terminal.app or an editor), the app's terminals opened from no workspace, and the
// folders of open sessions that no workspace holds yet. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import { workspaceOf, type Workspace } from "@shared/workspaces";
import { sessionTabId } from "../store/tabs";

export type SidebarItem =
  /** A terminal running a Claude Code or Codex session: shown as the session. */
  | { kind: "session"; key: string; tabId: string; row: SessionRow }
  /** A terminal with no session in it (yet). */
  | { kind: "terminal"; key: string; tabId: string; name: string }
  /** A session running outside the app; it opens in a tab to read. */
  | { kind: "elsewhere"; key: string; tabId: string; row: SessionRow };

export interface SidebarGroup {
  /** The workspace; null for the terminals opened from none. */
  workspace: Workspace | null;
  items: SidebarItem[];
}

/** A folder where sessions are open that no workspace holds. */
export interface LooseFolder {
  folder: string;
  rows: SessionRow[];
}

export interface TerminalInfo {
  id: string;
  name: string;
  /** The workspace it was opened from, if any. */
  workspace?: string;
}

export interface SidebarModel {
  groups: SidebarGroup[];
  loose: LooseFolder[];
}

/** The app's terminals by the workspace they were opened from (each shown as the session it runs, if it runs one),
 *  then the open sessions running elsewhere by the workspace whose folder holds them; the rest by folder. */
export function sidebarGroups(workspaces: Workspace[], rows: SessionRow[], terminals: TerminalInfo[]): SidebarModel {
  const known = new Set(workspaces.map((w) => w.id));
  const ours = new Set(terminals.map((t) => t.id));
  const sessionIn = new Map(rows.filter((r) => r.live && r.terminal).map((r) => [r.terminal!, r]));
  const item = (t: TerminalInfo): SidebarItem => {
    const row = sessionIn.get(t.id);
    return row ? { kind: "session", key: `t:${t.id}`, tabId: t.id, row } : { kind: "terminal", key: `t:${t.id}`, tabId: t.id, name: t.name };
  };
  const elsewhere = rows.filter((r) => r.live && !(r.terminal && ours.has(r.terminal)));
  const placed = new Map<string, SidebarItem[]>(workspaces.map((w) => [w.id, []]));
  const looseBy = new Map<string, SessionRow[]>();
  for (const r of elsewhere) {
    const w = workspaceOf(r.cwd, workspaces);
    if (w) placed.get(w.id)!.push({ kind: "elsewhere", key: `s:${r.sid}`, tabId: sessionTabId(r.sid), row: r });
    else if (r.cwd) looseBy.set(r.cwd, [...(looseBy.get(r.cwd) ?? []), r]);
  }
  const groups: SidebarGroup[] = workspaces.map((w) => ({
    workspace: w,
    items: [...terminals.filter((t) => t.workspace === w.id).map(item), ...placed.get(w.id)!],
  }));
  const loneTerminals = terminals.filter((t) => !t.workspace || !known.has(t.workspace)).map(item);
  if (loneTerminals.length) groups.push({ workspace: null, items: loneTerminals });
  const loose = [...looseBy].map(([folder, rs]) => ({ folder, rows: rs })).sort((a, b) => a.folder.localeCompare(b.folder));
  return { groups, loose };
}
