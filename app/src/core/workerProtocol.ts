import type { DashboardOptions, DashboardState } from "@shared/dashboard";
import type { QueryKind, QueryReply } from "@shared/queries";
import type { ShellProcess } from "./terminalLinks";

/** What the main process tells the dashboard's thread: what the window chose to see, and the app's terminals. */
export type ToDashboard =
  | { type: "options"; options: DashboardOptions }
  | { type: "shells"; shells: ShellProcess[] }
  /** What each of the app's terminals shows now, by terminal id. */
  | { type: "screens"; screens: Record<string, string> }
  /** A query from the window, answered with the same id. */
  | { type: "query"; id: number; kind: QueryKind; args: unknown };

/** What the dashboard's thread posts back. */
export type FromDashboard =
  | { type: "state"; state: DashboardState }
  | { type: "answer"; id: number; reply: QueryReply<QueryKind> };
