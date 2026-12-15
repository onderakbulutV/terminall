// What the sidebar lists: each workspace with the sessions in its folders (those running in the app's terminals and
// those running elsewhere, in Terminal.app or an editor), then Other: the open sessions and the app's terminals that
// belong to no workspace. DOM-free, so it is tested in node.
import type { ChatAgent, ChatStatus } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import { checkoutOf, workspaceOf, type Workspace, type WorktreeRecord } from "@shared/workspaces";
import { chatTabId, sessionTabId } from "../store/tabs";

export type SidebarItem =
  /** A terminal running a Claude Code or Codex session: shown as the session. */
  | { kind: "session"; key: string; tabId: string; row: SessionRow }
  /** A terminal with no session in it (yet). */
  | { kind: "terminal"; key: string; tabId: string; name: string }
  /** A session running outside the app; it opens in a tab to read. */
  | { kind: "elsewhere"; key: string; tabId: string; row: SessionRow }
  /** A chat with Claude or Codex, running or kept from before. */
  | { kind: "chat"; key: string; tabId: string; chat: string; name: string; status: ChatStatus; agent: ChatAgent };

export interface SidebarGroup {
  /** The workspace; null for Other (what belongs to none). */
  workspace: Workspace | null;
  items: SidebarItem[];
  checkouts: Checkout[];
}

export interface Checkout {
  path: string;
  worktree: WorktreeRecord | null;
  items: SidebarItem[];
}

export interface ChatInfo {
  id: string;
  agent: ChatAgent;
  name: string;
  workspace?: string;
  status: ChatStatus;
  cwd?: string;
}

export interface TerminalInfo {
  id: string;
  name: string;
  /** The workspace it was opened from, if any. */
  workspace?: string;
  cwd?: string;
}

/** The app's terminals by the workspace they were opened from (each shown as the session it runs, if it runs one),
 *  then the open sessions running elsewhere by the workspace whose folder holds them. What belongs to no workspace
 *  goes in a last group, Other, shown only when it has something. */
export function sidebarGroups(workspaces: Workspace[], rows: SessionRow[], terminals: TerminalInfo[], chats: ChatInfo[] = []): SidebarGroup[] {
  const known = new Set(workspaces.map((w) => w.id));
  const ours = new Set(terminals.map((t) => t.id));
  const sessionIn = new Map(rows.filter((r) => r.live && r.terminal).map((r) => [r.terminal!, r]));
  const item = (t: TerminalInfo): SidebarItem => {
    const row = sessionIn.get(t.id);
    return row ? { kind: "session", key: `t:${t.id}`, tabId: t.id, row } : { kind: "terminal", key: `t:${t.id}`, tabId: t.id, name: t.name };
  };
  const elsewhere = rows.filter((r) => r.live && !(r.terminal && ours.has(r.terminal)));
  const placed = new Map<string, SidebarItem[]>(workspaces.map((w) => [w.id, []]));
  const other: SidebarItem[] = [];
  for (const r of elsewhere) {
    const w = workspaceOf(r.cwd, workspaces);
    (w ? placed.get(w.id)! : other).push({ kind: "elsewhere", key: `s:${r.sid}`, tabId: sessionTabId(r.sid), row: r });
  }
  const chat = (c: ChatInfo): SidebarItem => ({ kind: "chat", key: `c:${c.id}`, tabId: chatTabId(c.id), chat: c.id, name: c.name, status: c.status, agent: c.agent });
  const cwds = new Map<string, string>([...chats.map((c) => [`c:${c.id}`, c.cwd ?? ""] as const),
    ...terminals.map((t) => [`t:${t.id}`, sessionIn.get(t.id)?.cwd || t.cwd || ""] as const)]);
  const cwdOf = (i: SidebarItem) => (i.kind === "elsewhere" ? i.row.cwd : cwds.get(i.key) ?? "");
  const groups: SidebarGroup[] = workspaces.map((w) => {
    const items = [...chats.filter((c) => c.workspace === w.id).map(chat), ...terminals.filter((t) => t.workspace === w.id).map(item), ...placed.get(w.id)!];
    return { workspace: w, items, checkouts: checkoutsOf(w, items, cwdOf) };
  });
  const lone = [...chats.filter((c) => !c.workspace || !known.has(c.workspace)).map(chat),
    ...terminals.filter((t) => !t.workspace || !known.has(t.workspace)).map(item)];
  if (lone.length || other.length) groups.push({ workspace: null, items: [...lone, ...other], checkouts: [] });
  return groups;
}

function checkoutsOf(w: Workspace, items: SidebarItem[], cwdOf: (i: SidebarItem) => string): Checkout[] {
  const all: Checkout[] = [...w.folders.map((path) => ({ path, worktree: null, items: [] as SidebarItem[] })),
    ...(w.worktrees ?? []).map((t) => ({ path: t.path, worktree: t, items: [] as SidebarItem[] }))];
  for (const i of items) {
    const place = checkoutOf(cwdOf(i), w);
    (all.find((c) => c.path === place) ?? all[0]).items.push(i);
  }
  return all;
}
