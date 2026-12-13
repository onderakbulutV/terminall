import { useSheet } from "../store/sheet";
import { useTabs } from "../store/tabs";
import type { PageId } from "./pages";

/** Opens Settings over the dashboard, at `page`; `spot`: the session Settings › Tags brings into view. */
export function openSettings(page?: PageId, spot?: string): void {
  useTabs.getState().showDashboard();
  useSheet.getState().open("settings", { page, spot });
}
