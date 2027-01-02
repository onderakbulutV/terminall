import { create } from "zustand";
import { savedWidth, SIDE, SIDEBAR } from "../panes/widths";

const KEY = "terminall.layout";

/** What the sidebar shows, chosen in the activity bar. */
export type Activity = "workspaces" | "overview" | "agents" | "notes";
const ACTIVITIES: Activity[] = ["workspaces", "overview", "agents", "notes"];

/** The parts of the overview that open and close. */
export type OverviewPart = "sessionsOpen" | "idleOpen" | "feedShown";

interface Saved {
  sidebar: boolean;
  activity: Activity;
  collapsed: string[];
  /** The sidebar's width in px, as its divider was last dragged. */
  sidebarWidth: number;
  /** The side panel's width in px, as its divider was last dragged. */
  sideWidth: number;
  /** The overview's sessions table is open (folded: only its header shows, and the panels below take the room). */
  sessionsOpen: boolean;
  /** The idle sessions are listed in it (else only how many there are). */
  idleOpen: boolean;
  /** The overview has the live feed. */
  feedShown: boolean;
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
      sessionsOpen: raw.sessionsOpen !== false,
      idleOpen: raw.idleOpen === true,
      feedShown: raw.feedShown === true,
    };
  } catch {
    return { sidebar: true, activity: "workspaces", collapsed: [], sidebarWidth: SIDEBAR.initial, sideWidth: SIDE.initial,
      sessionsOpen: true, idleOpen: false, feedShown: false };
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
  /** Opens or closes a part of the overview. */
  flip(part: OverviewPart): void;
}

/** The window's own layout (the sidebar open or closed and what it shows, the workspaces folded, the sidebar's and
 *  the side panel's widths, what the overview shows), kept between launches. */
export const useLayout = create<LayoutStore>()((set, get) => {
  const keep = (change: Partial<Saved>) => {
    set(change);
    const { sidebar, activity, collapsed, sidebarWidth, sideWidth, sessionsOpen, idleOpen, feedShown } = get();
    localStorage.setItem(KEY, JSON.stringify({ sidebar, activity, collapsed, sidebarWidth, sideWidth, sessionsOpen, idleOpen, feedShown }));
  };
  return {
    ...load(),
    fullScreen: false,
    toggleSidebar: () => keep({ sidebar: !get().sidebar }),
    showActivity: (activity) => keep(get().sidebar && get().activity === activity ? { sidebar: false } : { sidebar: true, activity }),
    setSidebarWidth: (width) => keep({ sidebarWidth: Math.round(width) }),
    setSideWidth: (width) => keep({ sideWidth: Math.round(width) }),
    flip: (part) => keep({ [part]: !get()[part] }),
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
