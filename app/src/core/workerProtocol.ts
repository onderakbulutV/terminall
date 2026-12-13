import type { DashboardOptions, DashboardState } from "@shared/dashboard";
import type { SessionNotice } from "@shared/notifications";
import type { QueryKind, QueryReply } from "@shared/queries";
import type { PriceTable } from "./claude/pricing";
import type { DemoWorld } from "./demo/world";
import type { CoreSettings } from "./settings";
import type { ShellProcess } from "./terminalLinks";

/** What the dashboard's thread starts with (its workerData): the user's settings and prices, where the
 *  session tags are kept (null: in memory only), and the demo's world in demo mode. */
export interface DashboardInit {
  settings: CoreSettings;
  prices: PriceTable;
  tagsPath: string | null;
  demo?: DemoWorld | null;
}

/** What the main process tells the dashboard's thread: what the window chose to see, and the app's terminals. */
export type ToDashboard =
  | { type: "options"; options: DashboardOptions }
  | { type: "shells"; shells: ShellProcess[] }
  /** What each of the app's terminals shows now, by terminal id. */
  | { type: "screens"; screens: Record<string, string> }
  /** A query from the window, answered with the same id. */
  | { type: "query"; id: number; kind: QueryKind; args: unknown }
  /** The settings changed in the window (they apply from the next refresh). */
  | { type: "settings"; settings: CoreSettings };

/** What the dashboard's thread posts back. */
export type FromDashboard =
  | { type: "state"; state: DashboardState }
  | { type: "answer"; id: number; reply: QueryReply<QueryKind> }
  /** A session needs the user: post this macOS notification. */
  | { type: "notify"; notice: SessionNotice };
