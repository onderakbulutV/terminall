// A tab's companion beside it: a chat's terminal in its folder, a chat in a terminal's folder, or the session running
// in a terminal followed as a chat. Each opens the first time you ask and is shown beside its tab after that; you
// can as well work in either alone.
import type { ChatAgent } from "@shared/chat";
import { folderName } from "@shared/workspaces";
import { startChat } from "../store/chats";
import { followTabId, useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";

/** Each tab's companion tab, by the tab's id (both ways: a chat's terminal has the chat as its companion). */
const companions = new Map<string, string>();

const pair = (a: string, b: string) => { companions.set(a, b); companions.set(b, a); };

/** The tab's companion, while it is still open. */
export function companionOf(tabId: string): string | undefined {
  const id = companions.get(tabId);
  if (id && useTabs.getState().tabs.some((t) => t.id === id)) return id;
  companions.delete(tabId);
  return undefined;
}

/** Whether `other` is shown beside `tabId` now (one in the middle, the other in the side panel). */
export function isBeside(s: { activeId: string | null; sideId: string | null; sideOpen: boolean }, tabId: string, other: string | undefined): boolean {
  return Boolean(other) && s.sideOpen && ((s.activeId === tabId && s.sideId === other) || (s.sideId === tabId && s.activeId === other));
}

/** Shows `other` beside `tabId`: in the side panel, or in the middle when `tabId` is the side panel's, and goes there. */
export function showBeside(tabId: string, other: string): void {
  const tabs = useTabs.getState();
  if (tabs.sideId === tabId) { tabs.select(other); tabs.setSideOpen(true); return; }
  tabs.openToSide(other);
  tabs.select(tabId);
  tabs.focusSide(true);
}

/** A chat's terminal: shown beside it (opened in its folder the first time), or hidden when it is beside it. */
export function toggleTerminalBeside(chatTabId: string, cwd: string, workspace?: string): void {
  const tabs = useTabs.getState();
  const terminal = companionOf(chatTabId);
  if (terminal && isBeside(tabs, chatTabId, terminal) && tabs.activeId === chatTabId) { tabs.setSideOpen(false); return; }
  const id = terminal ?? terminals.open({ launch: { cwd }, name: `Terminal · ${folderName(cwd)}`, background: true, workspace });
  pair(chatTabId, id);
  showBeside(chatTabId, id);
}

/** A chat beside a terminal: its chat shown again, or a new one with `agent` started in `cwd`. */
export async function chatBesideTerminal(terminalId: string, agent: ChatAgent, cwd: string, workspace?: string): Promise<void> {
  const known = companionOf(terminalId);
  if (known) { showBeside(terminalId, known); return; }
  const chat = await startChat(agent, cwd, workspace);
  if (!chat) return;
  pair(terminalId, chat);
  showBeside(terminalId, chat);
}

/** A session running in a terminal, followed as a chat beside it (its one follow tab, opened the first time), or
 *  hidden when it is beside it. */
export function followBesideTerminal(terminalId: string, sid: string, name: string): void {
  const tabs = useTabs.getState();
  const id = followTabId(sid);
  if (tabs.activeId === terminalId && isBeside(tabs, terminalId, id)) { tabs.setSideOpen(false); return; }      // shown beside: hidden again
  if (!tabs.tabs.some((t) => t.id === id)) {
    tabs.openFollow(sid, name);
    tabs.select(terminalId);
  }
  pair(terminalId, id);
  showBeside(terminalId, id);
}
