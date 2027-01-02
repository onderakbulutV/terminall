import { useLayout } from "../store/layout";
import { useSheet } from "../store/sheet";

/** Opens a project's notes in the Notes tab. */
export const openNotes = (root: string): void => useSheet.getState().open("notes", { root });

/** Shows the projects with their notes in the sidebar. */
export function showNotes(): void {
  const { sidebar, activity, showActivity } = useLayout.getState();
  if (!sidebar || activity !== "notes") showActivity("notes");
}
