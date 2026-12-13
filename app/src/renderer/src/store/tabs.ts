import { create } from "zustand";

/** What a tab in the middle of the window shows. */
export type TabKind = "terminal" | "overview" | "view" | "session" | "chat";

export interface Tab {
  id: string;
  kind: TabKind;
  /** A terminal's "Terminal 3", a view's title, a session's name: given when it opens. */
  name: string;
  /** The title a terminal's shell or program set, if any; shown instead of the name. */
  title: string;
  /** A view's kind and what it was opened for (kind "view"). */
  view?: { kind: string; args: Record<string, unknown> };
  /** The session a session tab shows (kind "session"). */
  sid?: string;
  /** The Claude chat a chat tab shows (kind "chat"). */
  chat?: string;
  /** The workspace a terminal or chat was opened from; it is listed under it in the sidebar. */
  workspace?: string;
}

export const OVERVIEW_ID = "overview";

interface TabsState {
  tabs: Tab[];
  activeId: string | null;
  /** Terminals opened so far, for their names. */
  opened: number;
  /** Shows the overview tab, opening it when it is closed. */
  showOverview(): void;
  /** Adds a terminal tab, named `name` (else "Terminal n"), shown at once unless `background`, belonging to
   *  `workspace` when opened from one. */
  add(id: string, name?: string, background?: boolean, workspace?: string): void;
  /** Shows the view `kind`, in its one tab (opened if needed, and given `args`). */
  openView(kind: string, title: string, args?: Record<string, unknown>): void;
  /** Shows a session that runs outside the app's terminals, in its one tab. */
  openSession(sid: string, name: string): void;
  /** Shows a Claude chat in its one tab, belonging to `workspace` when started from one. */
  openChat(chat: string, name: string, workspace?: string): void;
  remove(id: string): void;
  select(id: string): void;
  selectNext(step: 1 | -1): void;
  /** Shows the tab in place `n` (1 is the first), or with 9 the last one; nothing when there is no such tab. */
  selectAt(n: number): void;
  rename(id: string, title: string): void;
}

const OVERVIEW: Tab = { id: OVERVIEW_ID, kind: "overview", name: "Overview", title: "" };
const viewId = (kind: string) => `view:${kind}`;
export const sessionTabId = (sid: string) => `session:${sid}`;
export const chatTabId = (chat: string) => `chat:${chat}`;

/** Adds `tab` at the end, or replaces the tab with its id. */
function upsert(tabs: Tab[], tab: Tab): Tab[] {
  return tabs.some((t) => t.id === tab.id) ? tabs.map((t) => (t.id === tab.id ? tab : t)) : [...tabs, tab];
}

/** The tabs in the middle of the window, in order, and the one shown. Only state: opening and ending terminals
 *  is done elsewhere (terminal/sessions.ts). */
export const useTabs = create<TabsState>()((set) => ({
  tabs: [OVERVIEW],
  activeId: OVERVIEW_ID,
  opened: 0,

  showOverview: () =>
    set((s) => ({ tabs: s.tabs.some((t) => t.id === OVERVIEW_ID) ? s.tabs : [OVERVIEW, ...s.tabs], activeId: OVERVIEW_ID })),

  add: (id, name, background = false, workspace) =>
    set((s) => ({
      tabs: [...s.tabs, { id, kind: "terminal", name: name || `Terminal ${s.opened + 1}`, title: "", ...(workspace ? { workspace } : {}) }],
      activeId: background ? (s.activeId ?? id) : id,
      opened: s.opened + 1,
    })),

  openView: (kind, title, args = {}) =>
    set((s) => ({
      tabs: upsert(s.tabs, { id: viewId(kind), kind: "view", name: title, title: "", view: { kind, args } }),
      activeId: viewId(kind),
    })),

  openSession: (sid, name) =>
    set((s) => ({ tabs: upsert(s.tabs, { id: sessionTabId(sid), kind: "session", name, title: "", sid }), activeId: sessionTabId(sid) })),

  openChat: (chat, name, workspace) =>
    set((s) => ({
      tabs: upsert(s.tabs, { id: chatTabId(chat), kind: "chat", name, title: "", chat, ...(workspace ? { workspace } : {}) }),
      activeId: chatTabId(chat),
    })),

  remove: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      if (index < 0) return s;
      const tabs = s.tabs.filter((t) => t.id !== id);
      // the closed tab's neighbour is shown: the one after it, else the one before
      const activeId = s.activeId === id ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null) : s.activeId;
      return { tabs, activeId };
    }),

  select: (id) => set((s) => (s.tabs.some((t) => t.id === id) ? { activeId: id } : s)),

  selectAt: (n) =>
    set((s) => {
      const tab = n >= 9 ? s.tabs.at(-1) : s.tabs[n - 1];
      return tab ? { activeId: tab.id } : s;
    }),
  selectNext: (step) =>
    set((s) => {
      if (s.tabs.length < 2) return s;
      const index = s.tabs.findIndex((t) => t.id === s.activeId);
      return { activeId: s.tabs[(index + step + s.tabs.length) % s.tabs.length].id };
    }),

  rename: (id, title) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)) })),
}));

/** The tab shown, if any. */
export const activeTab = (s: { tabs: Tab[]; activeId: string | null }): Tab | undefined =>
  s.tabs.find((t) => t.id === s.activeId);

/** The terminal tabs only (each has a shell in the main process). */
export const terminalTabs = (tabs: Tab[]): Tab[] => tabs.filter((t) => t.kind === "terminal");

/** Whether the one-letter keys are free: the tab shown is the overview or a session (views and terminals take
 *  their own keys). */
export const lettersFree = (s: { tabs: Tab[]; activeId: string | null }): boolean => {
  const kind = activeTab(s)?.kind;
  return kind === "overview" || kind === "session";
};
