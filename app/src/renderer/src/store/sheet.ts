// The views (the Python app's "sheets") open as tabs in the middle of the window. This keeps the old calls
// (useSheet.getState().open / close / sheet) working on top of the tabs.
import { SHEET_TITLES } from "../sheets/titles";
import { focusedTab, useTabs } from "./tabs";

/** A view: its kind, and what it was opened for. */
export interface OpenSheet {
  kind: string;
  args: Record<string, unknown>;
}

interface SheetFacade {
  /** The view you are in (null when that tab isn't a view). */
  sheet: OpenSheet | null;
  open(kind: string, args?: Record<string, unknown>): void;
  /** Closes the view you are in. */
  close(): void;
}

function facade(): SheetFacade {
  const tab = focusedTab(useTabs.getState());
  return {
    sheet: tab?.kind === "view" && tab.view ? tab.view : null,
    open: (kind, args = {}) => useTabs.getState().openView(kind, SHEET_TITLES[kind] ?? kind, args),
    close: () => {
      const shown = focusedTab(useTabs.getState());
      if (shown?.kind === "view") useTabs.getState().remove(shown.id);
    },
  };
}

export const useSheet = { getState: facade };
