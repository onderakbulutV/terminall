import { create } from "zustand";
import type { DashboardOptions, DashboardState } from "@shared/dashboard";
import { keepSame } from "@shared/keepSame";

interface DashboardStore {
  state: DashboardState | null;
  options: DashboardOptions;
  /** Only the rows that need attention (the table's own filter: the dashboard thread sends every row). */
  attention: boolean;
  receive(state: DashboardState): void;
  /** Shows or hides closed sessions. */
  showClosed(show: boolean): void;
  /** Selects a session; the same session again (or null) clears the selection. */
  focus(sid: string | null): void;
  /** Selects a session (null: none), whichever was selected before. */
  select(sid: string | null): void;
  /** Recently edited files of every session, or only the selected session's. */
  showAllFiles(all: boolean): void;
  /** The live feed of every session, or only the selected session's. */
  showAllFeed(all: boolean): void;
  /** Only the rows waiting for an answer or possibly stuck, or every row. */
  showAttention(on: boolean): void;
}

/** The latest dashboard from the main process, and what the window chose to see. */
export const useDashboard = create<DashboardStore>()((set, get) => {
  const change = (options: Partial<DashboardOptions>) => {
    const next = { ...get().options, ...options };
    set({ options: next });
    window.terminall.dashboard.setOptions(next);
  };
  return {
    state: null,
    options: { includeClosed: false, feedFor: null },
    attention: false,
    // what didn't change keeps its object, so only the parts that changed are drawn again
    receive: (state) => {
      const kept = keepSame(get().state, state);
      if (kept !== get().state) set({ state: kept });
    },
    showClosed: (show) => change({ includeClosed: show }),
    focus: (sid) => change({ feedFor: sid === get().options.feedFor ? null : sid }),
    select: (sid) => {
      if (sid !== get().options.feedFor) change({ feedFor: sid });
    },
    showAllFiles: (all) => change({ filesAll: all }),
    showAllFeed: (all) => change({ feedAll: all }),
    showAttention: (on) => set({ attention: on }),
  };
});
