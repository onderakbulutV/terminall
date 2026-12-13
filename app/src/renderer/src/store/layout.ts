import { create } from "zustand";

const KEY = "terminall.layout";

interface Saved {
  sidebar: boolean;
  collapsed: string[];
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return { sidebar: raw.sidebar !== false, collapsed: Array.isArray(raw.collapsed) ? raw.collapsed.filter((x) => typeof x === "string") : [] };
  } catch {
    return { sidebar: true, collapsed: [] };
  }
}

interface LayoutStore extends Saved {
  toggleSidebar(): void;
  /** Folds or unfolds a workspace in the sidebar ("" is Other). */
  toggleGroup(id: string): void;
}

/** The window's own layout (the sidebar open or closed, the workspaces folded), kept between launches. */
export const useLayout = create<LayoutStore>()((set, get) => {
  const keep = (change: Partial<Saved>) => {
    set(change);
    const { sidebar, collapsed } = get();
    localStorage.setItem(KEY, JSON.stringify({ sidebar, collapsed }));
  };
  return {
    ...load(),
    toggleSidebar: () => keep({ sidebar: !get().sidebar }),
    toggleGroup: (id) => {
      const collapsed = get().collapsed;
      keep({ collapsed: collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id] });
    },
  };
});
