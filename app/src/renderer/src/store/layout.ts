import { create } from "zustand";
import { savedWidth, SIDE, SIDEBAR } from "../panes/widths";

const KEY = "terminall.layout";

/** What the sidebar shows, chosen in the activity bar. */
export type Activity = "workspaces" | "overview" | "chat" | "agents" | "git";
const ACTIVITIES: Activity[] = ["workspaces", "overview", "chat", "agents", "git"];

interface Saved {
  sidebar: boolean;
  activity: Activity;
  collapsed: string[];
  /** The sidebar's width in px, as its divider was last dragged. */
  sidebarWidth: number;
  /** The side panel's width in px, as its divider was last dragged. */
  sideWidth: number;
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      sidebar: raw.sidebar !== false,
      activity: ACTIVITIES.includes(raw.activity as Activity) ? (raw.activity as Activity) : "workspaces",
      collapsed: Array.isArray(raw.collapsed) ? raw.collapsed.filter((x) => typeof x === "string") : [],
      sidebarWidth: savedWidth(raw.sidebarWidth, SIDEBAR),
      sideWidth: savedWidth(raw.sideWidth, SIDE),
    };
  } catch {
    return { sidebar: true, activity: "workspaces", collapsed: [], sidebarWidth: SIDEBAR.initial, sideWidth: SIDE.initial };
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
  setSidebarWidth(width: number): void;
  setSideWidth(width: number): void;
}

/** The window's own layout (the sidebar open or closed and what it shows, the workspaces folded, the sidebar's and
 *  the side panel's widths), kept between launches. */
export const useLayout = create<LayoutStore>()((set, get) => {
  const keep = (change: Partial<Saved>) => {
    set(change);
    const { sidebar, activity, collapsed, sidebarWidth, sideWidth } = get();
    localStorage.setItem(KEY, JSON.stringify({ sidebar, activity, collapsed, sidebarWidth, sideWidth }));
  };
  return {
    ...load(),
    fullScreen: false,
    toggleSidebar: () => keep({ sidebar: !get().sidebar }),
    showActivity: (activity) => keep(get().sidebar && get().activity === activity ? { sidebar: false } : { sidebar: true, activity }),
    setSidebarWidth: (width) => keep({ sidebarWidth: Math.round(width) }),
    setSideWidth: (width) => keep({ sideWidth: Math.round(width) }),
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
