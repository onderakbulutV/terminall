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
  activeId: string | null;
  opened: number;
  add(id: string): void;
  remove(id: string): void;
  select(id: string): void;
  selectNext(step: 1 | -1): void;
  rename(id: string, title: string): void;
}

/** The terminal tabs and which one is shown. Only state: opening and ending terminals is done elsewhere. */
export const useTabs = create<TabsState>()((set) => ({
  tabs: [],
  activeId: null,
  opened: 0,

  add: (id) =>
    set((s) => ({
      tabs: [...s.tabs, { id, name: `Terminal ${s.opened + 1}`, title: "" }],
      activeId: id,
      opened: s.opened + 1,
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

  selectNext: (step) =>
    set((s) => {
      if (s.tabs.length < 2) return s;
      const index = s.tabs.findIndex((t) => t.id === s.activeId);
      return { activeId: s.tabs[(index + step + s.tabs.length) % s.tabs.length].id };
    }),

  rename: (id, title) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)) })),
}));
