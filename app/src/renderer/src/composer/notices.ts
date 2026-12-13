import type { CommandNotice } from "@shared/commandBar";
import { tell } from "../feedback/feedback";

/** Shows each notice as a toast, for as long as it asks. */
export function showNotices(notices: CommandNotice[]): void {
  for (const n of notices) if (n.message) tell(n.severity, n.message);
}
