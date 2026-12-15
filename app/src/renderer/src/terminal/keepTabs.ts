// Keeps the tabs between runs of the app: opens the ones kept at the last close (each terminal in its folder, its
// Claude Code or Codex session continued, one after another), then saves them whenever they change.
import { chatTitle } from "../chat/chatTitle";
import { useDashboard } from "../store/dashboard";
import { chatTabId, OVERVIEW_ID, useTabs } from "../store/tabs";
import type { SavedTabs } from "@shared/tabLayout";
import { terminals } from "./sessions";
import { launchOf, savedTabs, type TerminalFacts } from "./tabLayout";

/** Between two kept sessions starting again. */
const STAGGER_MS = 600;
/** Saving waits for the tabs to settle. */
const SAVE_AFTER_MS = 400;

/** Terminals a session was seen running in. */
const seen = new Set<string>();

const facts: TerminalFacts = {
  row: (id) => {
    const row = useDashboard.getState().state?.sessions.find((r) => r.live && r.terminal === id);
    if (row) seen.add(id);
    return row;
  },
  launch: (id) => terminals.get(id)?.launchedWith ?? {},
  seen: (id) => seen.has(id),
};

export async function keepTabs(): Promise<void> {
  const saved = await window.terminall.tabLayout.load();
  if (saved?.tabs.length) await reopen(saved);
  let last = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    timer = null;
    const layout = savedTabs(useTabs.getState(), facts);
    const text = JSON.stringify(layout);
    if (text === last) return;
    last = text;
    window.terminall.tabLayout.save(layout);
  };
  const later = () => { timer ??= setTimeout(save, SAVE_AFTER_MS); };
  useTabs.subscribe(later);
  useDashboard.subscribe(later);
  later();
}

/** Opens the kept tabs again, in their order, with the one shown and the side panel as they were (a tab an older
 *  version kept in the side panel opens in the middle like the others). */
async function reopen(saved: SavedTabs): Promise<void> {
  const chats = new Map((await window.terminall.chat.list()).map((c) => [c.id, c]));
  const tabs = useTabs.getState();
  let agents = 0;
  const ids = saved.tabs.map((t): string | null => {
    if (t.kind === "overview") return OVERVIEW_ID;
    if (t.kind === "terminal") {
      const launch = launchOf(t);
      const startDelay = launch.agent ? STAGGER_MS * agents++ : 0;
      return terminals.open({ launch, name: t.name || undefined, background: true, workspace: t.workspace, startDelay });
    }
    const chat = chats.get(t.chat);                         // a chat removed since isn't opened
    if (!chat) return null;
    tabs.openChat(chat.id, chatTitle(chat), chat.workspace);
    return chatTabId(chat.id);
  });
  if (!saved.tabs.some((t) => t.kind === "overview")) tabs.remove(OVERVIEW_ID);
  ids.filter((id): id is string => id !== null).forEach((id, i) => tabs.move(id, i));
  const at = (i: number | null) => (i === null ? null : ids[i]);
  const active = at(saved.active);
  if (active) tabs.select(active);
  if (saved.sideChat && chats.has(saved.sideChat)) tabs.setSideChat(saved.sideChat);
  if (saved.sideView) tabs.showSideView(saved.sideView);
  tabs.setSideOpen(saved.sideOpen);
  tabs.focusSide(false);
}
