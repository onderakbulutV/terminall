import { create } from "zustand";

export interface Tab {
  id: string;
  title: string;
}

interface TabsState {
  tabs: Tab[];
  activeId: string | null;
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

  add: (id) => set((s) => ({ tabs: [...s.tabs, { id, title: "" }], activeId: id })),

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
