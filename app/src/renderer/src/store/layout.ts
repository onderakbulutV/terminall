import { create } from "zustand";

const KEY = "terminall.layout";

/** What the sidebar shows, chosen in the activity bar. */
export type Activity = "workspaces" | "overview" | "chat" | "agents";
const ACTIVITIES: Activity[] = ["workspaces", "overview", "chat", "agents"];

interface Saved {
  sidebar: boolean;
  activity: Activity;
  collapsed: string[];
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      sidebar: raw.sidebar !== false,
      activity: ACTIVITIES.includes(raw.activity as Activity) ? (raw.activity as Activity) : "workspaces",
      collapsed: Array.isArray(raw.collapsed) ? raw.collapsed.filter((x) => typeof x === "string") : [],
    };
  } catch {
    return { sidebar: true, activity: "workspaces", collapsed: [] };
  }
}

interface LayoutStore extends Saved {
  /** The window is full screen (its buttons are hidden then). */
  fullScreen: boolean;
  toggleSidebar(): void;
  /** Shows `activity` in the sidebar; the one already shown hides the sidebar instead (and shows it again). */
  showActivity(activity: Activity): void;
  /** Folds or unfolds a workspace in the sidebar ("" is the last group). */
  toggleGroup(id: string): void;
}

/** The window's own layout (the sidebar open or closed and what it shows, the workspaces folded), kept between
 *  launches. */
export const useLayout = create<LayoutStore>()((set, get) => {
  const keep = (change: Partial<Saved>) => {
    set(change);
    const { sidebar, activity, collapsed } = get();
    localStorage.setItem(KEY, JSON.stringify({ sidebar, activity, collapsed }));
  };
  return {
    ...load(),
    fullScreen: false,
    toggleSidebar: () => keep({ sidebar: !get().sidebar }),
    showActivity: (activity) => keep(get().sidebar && get().activity === activity ? { sidebar: false } : { sidebar: true, activity }),
    toggleGroup: (id) => {
      const collapsed = get().collapsed;
      keep({ collapsed: collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id] });
    },
  };
});

/** Follows the window in and out of full screen. */
export function watchFullScreen(): void {
  void window.terminall.windowState.isFullScreen().then((fullScreen) => useLayout.setState({ fullScreen }));
  window.terminall.windowState.onFullScreen((fullScreen) => useLayout.setState({ fullScreen }));
}
