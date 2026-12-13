import { create } from "zustand";

export interface Tab {
  id: string;
  /** "Terminal 3": given when it opens, and kept while other tabs close. */
  name: string;
  /** The title its shell or program set, if any; shown instead of the name. */
  title: string;
}

interface TabsState {
  tabs: Tab[];
  /** The terminal shown, or the last one shown while the dashboard is. */
  activeId: string | null;
  /** The dashboard is shown instead of a terminal. */
  dashboard: boolean;
  opened: number;
  showDashboard(): void;
  /** Adds a tab, named `name` (else "Terminal n") and shown at once unless `background`. */
  add(id: string, name?: string, background?: boolean): void;
  remove(id: string): void;
  select(id: string): void;
  selectNext(step: 1 | -1): void;
  rename(id: string, title: string): void;
}

/** The tabs (the dashboard, then the terminals) and which one is shown. Only state: opening and ending
 *  terminals is done elsewhere. */
export const useTabs = create<TabsState>()((set) => ({
  tabs: [],
  activeId: null,
  dashboard: true,
  opened: 0,

  showDashboard: () => set({ dashboard: true }),

  add: (id, name, background = false) =>
    set((s) => ({
      tabs: [...s.tabs, { id, name: name || `Terminal ${s.opened + 1}`, title: "" }],
      activeId: background ? (s.activeId ?? id) : id,
      dashboard: background ? s.dashboard : false,
      opened: s.opened + 1,
    })),

  remove: (id) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.id === id);
      if (index < 0) return s;
      const tabs = s.tabs.filter((t) => t.id !== id);
      // the closed tab's neighbour is shown: the one after it, else the one before
      const activeId = s.activeId === id ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null) : s.activeId;
      return { tabs, activeId, dashboard: s.dashboard || !tabs.length };   // no terminal left: the dashboard
    }),

  select: (id) => set((s) => (s.tabs.some((t) => t.id === id) ? { activeId: id, dashboard: false } : s)),

  selectNext: (step) =>
    set((s) => {
      if (!s.tabs.length) return s;
      if (s.dashboard) return { dashboard: false, activeId: s.activeId ?? s.tabs[0].id };   // back to the terminals
      const index = s.tabs.findIndex((t) => t.id === s.activeId);
      return { activeId: s.tabs[(index + step + s.tabs.length) % s.tabs.length].id };
    }),

  rename: (id, title) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)) })),
}));
