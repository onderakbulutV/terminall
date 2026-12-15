import { create } from "zustand";
import type { GitTarget } from "@shared/git";
import type { FileRef } from "@shared/files";

/** What a tab in the middle of the window shows. */
export type TabKind = "terminal" | "overview" | "view" | "session" | "chat" | "follow" | "git" | "file";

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
  file?: FileRef;
  /** The workspace a terminal or chat was opened from; it is listed under it in the sidebar. */
  workspace?: string;
}

export const OVERVIEW_ID = "overview";

interface TabsState {
  tabs: Tab[];
  /** The tab shown in the middle of the window. */
  activeId: string | null;
  /** The side panel's tabs, in the order of its own strip (never in the middle's); it keeps them while hidden. */
  sideTabs: string[];
  /** The side panel's tab shown, one of `sideTabs`, if any. */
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
  openFile(id: string, file: FileRef, name: string): void;
  /** Shows source control as a tab, in the side panel. */
  openGitPanel(): void;
  remove(id: string): void;
  select(id: string): void;
  selectNext(step: 1 | -1): void;
  /** Shows the tab in place `n` (1 is the first), or with 9 the last one; nothing when there is no such tab. */
  selectAt(n: number): void;
  rename(id: string, title: string): void;
  /** Puts a tab in the side panel, beside the ones there, and shows it; only a tab that fits its width goes there
   *  (fitsSide), and not the middle's last tab. */
  openToSide(id: string): void;
  /** Shows or hides the side panel; hidden, it keeps its tab (still open among the others) for when it is shown again. */
  setSideOpen(open: boolean): void;
  toggleSide(): void;
  /** Takes a side panel's tab to the middle (source control stays); the panel hides when it has none left. */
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

/** Source control only ever shows in the side panel: it doesn't go to the middle. */
export const isPanelOnly = (id: string): boolean => id === GIT_PANEL_TAB_ID;

/** Whether a tab reads well at the side panel's width: source control, terminals, chats and sessions followed as
 *  chats. The overview, the views (Settings, the Library, Agents…), diffs and pull requests need the middle's room. */
export const fitsSide = (tab: Pick<Tab, "id" | "kind">): boolean =>
  isPanelOnly(tab.id) || tab.kind === "terminal" || tab.kind === "chat" || tab.kind === "follow";

/** The middle's tabs, in the strip along the top: all but the side panel's, which are in its own strip. */
export const stripTabs = (tabs: Tab[], sideTabs: string[]): Tab[] => tabs.filter((t) => !sideTabs.includes(t.id) && !isPanelOnly(t.id));

/** What showing tab `id` changes: the middle shows it, unless it is one of the side panel's, which then shows it. */
const showing = (s: { sideTabs: string[] }, id: string) =>
  (s.sideTabs.includes(id) ? { sideId: id, sideOpen: true, sideFocused: true } : { activeId: id, sideFocused: false });

/** The middle's tab next to `index` once it is gone (the one after it, else the one before). */
function neighbour(tabs: Tab[], index: number, sideTabs: string[]): string | null {
  const middle = (t: Tab) => !sideTabs.includes(t.id) && !isPanelOnly(t.id);
  const left = tabs.slice(0, index).filter(middle);
  const right = tabs.slice(index + 1).filter(middle);
  return (right[0] ?? left.at(-1))?.id ?? null;
}

/** The side panel's tabs without `id`, and the one shown then (the one beside it, when it was the one shown). */
function withoutSide(s: { sideTabs: string[]; sideId: string | null }, id: string): { sideTabs: string[]; sideId: string | null } {
  const at = s.sideTabs.indexOf(id);
  const sideTabs = s.sideTabs.filter((x) => x !== id);
  const sideId = s.sideId === id ? (sideTabs[at] ?? sideTabs[at - 1] ?? null) : s.sideId;
  return { sideTabs, sideId };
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
  sideTabs: [],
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
      return { tabs, activeId: GIT_TAB_ID, sideFocused: false };
    }),

  openFile: (id, file, name) =>
    set((s) => ({ tabs: upsert(s.tabs, { id, kind: "file", name, title: "", file }), ...showing(s, id) })),

  openGitPanel: () =>
    set((s) => {
      const tabs = upsert(s.tabs, { id: GIT_PANEL_TAB_ID, kind: "git", name: "Source Control", title: "", git: { kind: "panel" } });
      const sideTabs = s.sideTabs.includes(GIT_PANEL_TAB_ID) ? s.sideTabs : [GIT_PANEL_TAB_ID, ...s.sideTabs];
      return { tabs, sideTabs, sideId: GIT_PANEL_TAB_ID, sideOpen: true, sideFocused: true };
    }),

  remove: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      if (index < 0) return s;
      const tabs = s.tabs.filter((t) => t.id !== id);
      if (s.sideTabs.includes(id)) {
        const side = withoutSide(s, id);
        return side.sideTabs.length ? { tabs, ...side } : { tabs, ...side, sideOpen: false, sideFocused: false };
      }
      // the closed tab's neighbour is shown: the one after it, else the one before (the side panel keeps its own)
      const activeId = s.activeId === id ? neighbour(s.tabs, index, s.sideTabs) : s.activeId;
      return { tabs, activeId };
    }),

  select: (id) => set((s) => (s.tabs.some((t) => t.id === id) ? showing(s, id) : s)),

  selectAt: (n) =>
    set((s) => {
      const shown = stripTabs(s.tabs, s.sideTabs);
      const tab = n >= 9 ? shown.at(-1) : shown[n - 1];
      return tab ? showing(s, tab.id) : s;
    }),
  selectNext: (step) =>
    set((s) => {
      const middle = stripTabs(s.tabs, s.sideTabs);
      if (middle.length < 2) return s;
      const index = middle.findIndex((t) => t.id === s.activeId);
      return { activeId: middle[(index + step + middle.length) % middle.length].id, sideFocused: false };
    }),

  rename: (id, title) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)) })),

  openToSide: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      const tab = s.tabs[index];
      if (!tab || !fitsSide(tab)) return s;
      if (s.sideTabs.includes(id)) return { sideId: id, sideOpen: true, sideFocused: true };
      const sideTabs = [...s.sideTabs, id];
      if (id !== s.activeId) return { sideTabs, sideId: id, sideOpen: true, sideFocused: true };
      const activeId = neighbour(s.tabs, index, s.sideTabs);   // the tab in the middle moves over: its neighbour takes its place
      return activeId ? { sideTabs, sideId: id, activeId, sideOpen: true, sideFocused: true } : s;
    }),

  setSideOpen: (open) => set((s) => (s.sideOpen === open ? s : { sideOpen: open, sideFocused: open && s.sideFocused })),
  toggleSide: () => set((s) => ({ sideOpen: !s.sideOpen, sideFocused: false })),

  toMiddle: (id) =>
    set((s) => {
      if (!s.sideTabs.includes(id) || isPanelOnly(id)) return s;
      const side = withoutSide(s, id);
      return { ...side, activeId: id, sideFocused: false, ...(side.sideTabs.length ? {} : { sideOpen: false }) };
    }),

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
