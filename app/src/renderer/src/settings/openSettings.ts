import type { PageId } from "./pages";
import { useSettingsDialog } from "./settingsOpen";

/** Opens Settings at `page`; `spot`: the session Settings › Tags brings into view. A second call while open closes it. */
export function openSettings(page?: PageId, spot?: string): void {
  const now = useSettingsDialog.getState();
  if (now.open && !page && !spot) return useSettingsDialog.setState({ open: false });
  useSettingsDialog.setState({ open: true, page, spot });
}
