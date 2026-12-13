import type { CommandNotice } from "@shared/commandBar";
import { notify } from "../store/toasts";

/** Shows each notice as a toast, for as long as it asks. */
export function showNotices(notices: CommandNotice[]): void {
  for (const n of notices) if (n.message) notify(n.message, n.severity, Math.max(1.5, n.timeout));
}
