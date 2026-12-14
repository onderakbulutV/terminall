import { create } from "zustand";
import type { GitTarget } from "@shared/git";

/** What a tab in the middle of the window shows. */
export type TabKind = "terminal" | "overview" | "view" | "session" | "chat" | "follow" | "git";

export interface Tab {
  id: string;
  kind: TabKind;
  /** A terminal's "Terminal 3", a view's title, a session's name: given when it opens. */
  name: string;
  /** The title a terminal's shell or program set, if any; shown instead of the name. */
  title: string;
  /** A view's kind and what it was opened for (kind "view"). */
  view?: { kind: string; args: Record<string, unknown> };
  /** The session a session tab shows, or a follow tab follows (kinds "session" and "follow"). */
  sid?: string;
  /** The Claude chat a chat tab shows (kind "chat"). */
  chat?: string;
  /** What the Git tab shows (kind "git"). */
  git?: GitTarget;
  /** The workspace a terminal or chat was opened from; it is listed under it in the sidebar. */
  workspace?: string;
}

export const OVERVIEW_ID = "overview";

interface TabsState {
  tabs: Tab[];
  /** The tab shown in the middle of the window. */
  activeId: string | null;
  /** The side panel's tab, on the right of the middle (never the one in the middle), if any; it keeps it while hidden. */
  sideId: string | null;
  /** Whether the side panel is shown (empty, it says how to put a tab in it). */
  sideOpen: boolean;
  /** Whether you are in the side panel (⌘W and the like act on its tab then). */
  sideFocused: boolean;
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
  /** Shows a session running in a terminal here followed as a chat, in its one tab. */
  openFollow(sid: string, name: string): void;
  /** Shows a Claude chat in its one tab, belonging to `workspace` when started from one. */
  openChat(chat: string, name: string, workspace?: string): void;
  /** Shows `target` (a changed file's diff, a pull request) in the one Git tab, in the middle of the window, where
   *  there is room to read it; the next one opened takes its place. */
  openGit(target: GitTarget, name: string): void;
  /** Shows source control as a tab, in the side panel. */
  openGitPanel(): void;
  remove(id: string): void;
  select(id: string): void;
  selectNext(step: 1 | -1): void;
  /** Shows the tab in place `n` (1 is the first), or with 9 the last one; nothing when there is no such tab. */
  selectAt(n: number): void;
  rename(id: string, title: string): void;
  /** Shows a tab in the side panel (the tab there before goes back among the others); the overview stays in the
   *  middle, and so does a tab alone. */
  openToSide(id: string): void;
  /** Shows or hides the side panel; hidden, it keeps its tab (still open among the others) for when it is shown again. */
  setSideOpen(open: boolean): void;
  toggleSide(): void;
  /** Takes the side panel's tab to the middle, hiding the panel. */
  toMiddle(id: string): void;
  /** Whether you are in the side panel or in the middle. */
  focusSide(focused: boolean): void;
  /** Moves a tab to place `index` along the top (0 is the first). */
  move(id: string, index: number): void;
}

const OVERVIEW: Tab = { id: OVERVIEW_ID, kind: "overview", name: "Overview", title: "" };
const viewId = (kind: string) => `view:${kind}`;
export const sessionTabId = (sid: string) => `session:${sid}`;
export const chatTabId = (chat: string) => `chat:${chat}`;
export const followTabId = (sid: string) => `follow:${sid}`;
export const GIT_TAB_ID = "git";
export const GIT_PANEL_TAB_ID = "git:panel";

/** Source control only ever shows in the side panel: it doesn't go to the middle, and another tab put in the side
 *  panel takes its place (it opens again from the activity bar). */
export const isPanelOnly = (id: string): boolean => id === GIT_PANEL_TAB_ID;

/** The middle's tabs, in the strip along the top: all but the side panel's, which is in the side panel's own strip. */
export const stripTabs = (tabs: Tab[], sideId: string | null): Tab[] => tabs.filter((t) => t.id !== sideId && !isPanelOnly(t.id));

/** What showing tab `id` changes: the middle shows it, unless it is in the side panel, which then takes you. */
const showing = (s: { sideId: string | null }, id: string) =>
  (id === s.sideId ? { sideOpen: true, sideFocused: true } : { activeId: id, sideFocused: false });

/** The tab next to `index` once it is gone (the one after it, else the one before), skipping the side panel's. */
function neighbour(tabs: Tab[], index: number, skip: string | null): string | null {
  const left = tabs.slice(0, index).filter((t) => t.id !== skip && !isPanelOnly(t.id));
  const right = tabs.slice(index + 1).filter((t) => t.id !== skip && !isPanelOnly(t.id));
  return (right[0] ?? left.at(-1))?.id ?? null;
}

/** Adds `tab` at the end, or replaces the tab with its id. */
function upsert(tabs: Tab[], tab: Tab): Tab[] {
  return tabs.some((t) => t.id === tab.id) ? tabs.map((t) => (t.id === tab.id ? tab : t)) : [...tabs, tab];
}

/** The tabs in the middle of the window, in order, and the one shown. Only state: opening and ending terminals
 *  is done elsewhere (terminal/sessions.ts). */
export const useTabs = create<TabsState>()((set) => ({
  tabs: [OVERVIEW],
  activeId: OVERVIEW_ID,
  sideId: null,
  sideOpen: false,
  sideFocused: false,
  opened: 0,

  showOverview: () =>
    set((s) => ({ tabs: s.tabs.some((t) => t.id === OVERVIEW_ID) ? s.tabs : [OVERVIEW, ...s.tabs], activeId: OVERVIEW_ID, sideFocused: false })),

  add: (id, name, background = false, workspace) =>
    set((s) => ({
      tabs: [...s.tabs, { id, kind: "terminal", name: name || `Terminal ${s.opened + 1}`, title: "", ...(workspace ? { workspace } : {}) }],
      ...(background ? { activeId: s.activeId ?? id } : { activeId: id, sideFocused: false }),
      opened: s.opened + 1,
    })),

  openView: (kind, title, args = {}) =>
    set((s) => ({
      tabs: upsert(s.tabs, { id: viewId(kind), kind: "view", name: title, title: "", view: { kind, args } }),
      ...showing(s, viewId(kind)),
    })),

  openSession: (sid, name) =>
    set((s) => ({ tabs: upsert(s.tabs, { id: sessionTabId(sid), kind: "session", name, title: "", sid }), ...showing(s, sessionTabId(sid)) })),

  openFollow: (sid, name) =>
    set((s) => ({ tabs: upsert(s.tabs, { id: followTabId(sid), kind: "follow", name, title: "", sid }), ...showing(s, followTabId(sid)) })),

  openChat: (chat, name, workspace) =>
    set((s) => ({
      tabs: upsert(s.tabs, { id: chatTabId(chat), kind: "chat", name, title: "", chat, ...(workspace ? { workspace } : {}) }),
      ...showing(s, chatTabId(chat)),
    })),

  openGit: (target, name) =>
    set((s) => {
      const tabs = upsert(s.tabs, { id: GIT_TAB_ID, kind: "git", name, title: "", git: target });
      // it comes back to the middle if it was moved to the side panel
      const side = s.sideId === GIT_TAB_ID ? { sideId: null, sideOpen: false } : {};
      return { tabs, activeId: GIT_TAB_ID, sideFocused: false, ...side };
    }),

  openGitPanel: () =>
    set((s) => {
      const tabs = upsert(s.tabs, { id: GIT_PANEL_TAB_ID, kind: "git", name: "Source Control", title: "", git: { kind: "panel" } });
      if (s.activeId === GIT_PANEL_TAB_ID) return { tabs };
      return { tabs, sideId: GIT_PANEL_TAB_ID, sideOpen: true, sideFocused: true };
    }),

  remove: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      if (index < 0) return s;
      const tabs = s.tabs.filter((t) => t.id !== id);
      if (s.sideId === id) return { tabs, sideId: null, sideOpen: false, sideFocused: false };
      // the closed tab's neighbour is shown: the one after it, else the one before (the side panel keeps its own)
      const activeId = s.activeId === id ? neighbour(s.tabs, index, s.sideId) : s.activeId;
      return activeId ? { tabs, activeId } : { tabs, activeId: s.sideId, sideId: null, sideOpen: false, sideFocused: false };
    }),

  select: (id) => set((s) => (s.tabs.some((t) => t.id === id) ? showing(s, id) : s)),

  selectAt: (n) =>
    set((s) => {
      const shown = stripTabs(s.tabs, s.sideId);
      const tab = n >= 9 ? shown.at(-1) : shown[n - 1];
      return tab ? showing(s, tab.id) : s;
    }),
  selectNext: (step) =>
    set((s) => {
      const middle = s.tabs.filter((t) => t.id !== s.sideId && !isPanelOnly(t.id));
      if (middle.length < 2) return s;
      const index = middle.findIndex((t) => t.id === s.activeId);
      return { activeId: middle[(index + step + middle.length) % middle.length].id, sideFocused: false };
    }),

  rename: (id, title) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)) })),

  openToSide: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      if (index < 0 || id === OVERVIEW_ID) return s;
      if (id === s.sideId) return { sideOpen: true, sideFocused: true };
      // source control isn't a tab: the tab put in the side panel takes its place, and it closes
      const tabs = s.sideId && isPanelOnly(s.sideId) ? s.tabs.filter((t) => t.id !== s.sideId) : s.tabs;
      if (tabs !== s.tabs) {
        const activeId = id === s.activeId ? neighbour(tabs, tabs.findIndex((t) => t.id === id), null) : s.activeId;
        return activeId ? { tabs, sideId: id, activeId, sideOpen: true, sideFocused: true } : { tabs, sideId: id, sideOpen: true, sideFocused: true };
      }
      if (id !== s.activeId) return { sideId: id, sideOpen: true, sideFocused: true };
      const activeId = neighbour(s.tabs, index, null);         // the tab in the middle moves over: its neighbour takes its place
      return activeId ? { sideId: id, activeId, sideOpen: true, sideFocused: true } : s;
    }),

  setSideOpen: (open) => set((s) => (s.sideOpen === open ? s : { sideOpen: open, sideFocused: open && s.sideFocused })),
  toggleSide: () => set((s) => ({ sideOpen: !s.sideOpen, sideFocused: false })),

  toMiddle: (id) => set((s) => (id === s.sideId && !isPanelOnly(id) ? { sideId: null, sideOpen: false, activeId: id, sideFocused: false } : s)),

  focusSide: (focused) => set((s) => (s.sideOpen && s.sideFocused !== focused ? { sideFocused: focused } : s)),

  move: (id, index) =>
    set((s) => {
      const from = s.tabs.findIndex((t) => t.id === id);
      if (from < 0) return s;
      const tabs = s.tabs.filter((t) => t.id !== id);
      tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, s.tabs[from]);
      return { tabs };
    }),
}));

/** The tab shown, if any. */
export const activeTab = (s: { tabs: Tab[]; activeId: string | null }): Tab | undefined =>
  s.tabs.find((t) => t.id === s.activeId);

/** The terminal tabs only (each has a shell in the main process). */
export const terminalTabs = (tabs: Tab[]): Tab[] => tabs.filter((t) => t.kind === "terminal");

/** The tab you are in: the side panel's when you are there, else the one in the middle. */
export const focusedTab = (s: SideState): Tab | undefined =>
  (s.sideFocused ? sideTab(s) : undefined) ?? activeTab(s);

type SideState = { tabs: Tab[]; activeId: string | null; sideId: string | null; sideOpen: boolean; sideFocused: boolean };

/** The tab shown in the side panel, if it is shown and has one. */
export const sideTab = (s: { tabs: Tab[]; sideId: string | null; sideOpen: boolean }): Tab | undefined =>
  (s.sideOpen && s.sideId ? s.tabs.find((t) => t.id === s.sideId) : undefined);

/** Whether the one-letter keys are free: the tab you are in is the overview or a session (views and terminals take
 *  their own keys). */
export const lettersFree = (s: SideState): boolean => {
  const kind = focusedTab(s)?.kind;
  return kind === "overview" || kind === "session";
};
