// What the sidebar lists: each workspace with the open sessions and terminals in its folders, then the rest under
// "Other", so nothing that waits for you is out of sight. DOM-free, so it is tested in node.
import type { SessionRow } from "@shared/dashboard";
import { workspaceOf, type Workspace } from "@shared/workspaces";

export type SidebarItem =
  | { kind: "session"; key: string; row: SessionRow }
  | { kind: "terminal"; key: string; tabId: string; name: string; cwd: string };

export interface SidebarGroup {
  /** The workspace; null for "Other". */
  workspace: Workspace | null;
  items: SidebarItem[];
}

export interface TerminalInfo {
  id: string;
  name: string;
  /** The folder its shell is in now ("" when unknown). */
  cwd: string;
}

/** Sessions (open ones) and the app's plain terminals (those not running a session), by workspace. */
export function sidebarGroups(workspaces: Workspace[], rows: SessionRow[], terminals: TerminalInfo[]): SidebarGroup[] {
  const groups = new Map<string | null, SidebarItem[]>([...workspaces.map((w) => [w.id, []] as [string, SidebarItem[]]), [null, []]]);
  const put = (cwd: string, item: SidebarItem) => groups.get(workspaceOf(cwd, workspaces)?.id ?? null)!.push(item);
  const live = rows.filter((r) => r.live);
  const running = new Set(live.map((r) => r.terminal).filter(Boolean));
  for (const row of live) put(row.cwd, { kind: "session", key: `s:${row.sid}`, row });
  for (const t of terminals) {
    if (!running.has(t.id)) put(t.cwd, { kind: "terminal", key: `t:${t.id}`, tabId: t.id, name: t.name, cwd: t.cwd });
  }
  return [
    ...workspaces.map((w) => ({ workspace: w, items: groups.get(w.id)! })),
    ...(groups.get(null)!.length ? [{ workspace: null, items: groups.get(null)! }] : []),
  ];
}
