import { useSheet } from "../store/sheet";
import type { PageId } from "./pages";

/** Opens Settings as a tab, at `page`; `spot`: the session Settings › Tags brings into view. */
export function openSettings(page?: PageId, spot?: string): void {
  useSheet.getState().open("settings", { page, spot });
}
