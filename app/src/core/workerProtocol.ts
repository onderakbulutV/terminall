import type { DashboardOptions, DashboardState } from "@shared/dashboard";
import type { ShellProcess } from "./terminalLinks";

/** What the main process tells the dashboard's thread: what the window chose to see, and the app's terminals. */
export type ToDashboard =
  | { type: "options"; options: DashboardOptions }
  | { type: "shells"; shells: ShellProcess[] };

/** What the dashboard's thread posts back. */
export type FromDashboard = { type: "state"; state: DashboardState };
