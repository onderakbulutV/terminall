// Opening Agents as a tab (g, the palette, the sidebar, the status bar).
import { useSheet } from "../../store/sheet";

/** Opens Agents. */
export function openAgents(): void {
  useSheet.getState().open("agents");
}
