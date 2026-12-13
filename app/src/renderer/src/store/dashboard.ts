import { create } from "zustand";
import type { DashboardOptions, DashboardState } from "@shared/dashboard";

interface DashboardStore {
  state: DashboardState | null;
  options: DashboardOptions;
  receive(state: DashboardState): void;
  /** Shows or hides closed sessions. */
  showClosed(show: boolean): void;
  /** Shows only this session's feed; the same session again (or null) shows every session's. */
  focus(sid: string | null): void;
  /** Recently edited files of every session, or only the selected session's. */
  showAllFiles(all: boolean): void;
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
    receive: (state) => set({ state }),
    showClosed: (show) => change({ includeClosed: show }),
    focus: (sid) => change({ feedFor: sid === get().options.feedFor ? null : sid }),
    showAllFiles: (all) => change({ filesAll: all }),
  };
});
