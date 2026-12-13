// Opening the Library, the presets and the worktree form over the dashboard (from the palette and the keys).
import { useDashboard } from "../store/dashboard";
import { useSheet } from "../store/sheet";
import { useTabs } from "../store/tabs";

function show(kind: string, args: Record<string, unknown> = {}): void {
  useTabs.getState().showDashboard();
  useSheet.getState().open(kind, args);
}

export const openLibrary = (): void => show("library");
export const openPresets = (): void => show("presets");
/** The form starts from the row selected now; selecting another row later doesn't change it. */
export const openWorktree = (): void => show("worktree", { sid: useDashboard.getState().options.feedFor ?? "" });
