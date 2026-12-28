import type { ProgramStatus } from "./programStatus";
import type { DashboardOptions, DashboardState } from "@shared/dashboard";
import type { SessionNotice } from "@shared/notifications";
import type { Workspace } from "@shared/workspaces";
import type { QueryKind, QueryReply } from "@shared/queries";
import type { AgentSettings } from "./config/agentSettings";
import type { AgentInit } from "./agent/agentWorker";
import type { TerminalOp } from "./agent/agentWorld";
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
  /** The agents: their settings, and where their steps and agent types are kept. */
  agent?: AgentInit;
}

/** What the main process tells the dashboard's thread: what the window chose to see, and the app's terminals. */
export type ToDashboard =
  | { type: "options"; options: DashboardOptions }
  | { type: "shells"; shells: ShellProcess[] }
  /** The workspaces: their folders are the agents' projects, and with their worktrees the Git panel's. */
  | { type: "workspaces"; workspaces: Workspace[] }
  /** What each of the app's terminals shows now, and what its program says of itself, by terminal id. */
  | { type: "screens"; screens: Record<string, string>; programs: Record<string, ProgramStatus> }
  /** A query from the window, answered with the same id. */
  | { type: "query"; id: number; kind: QueryKind; args: unknown }
  /** The settings changed in the window (they apply from the next refresh). */
  | { type: "settings"; settings: CoreSettings }
  /** An agent call from the window (shared/agent.ts), answered with the same id. */
  | { type: "agent"; id: number; kind: string; args: unknown }
  /** Settings › Supervisor changed. */
  | { type: "agentSettings"; settings: AgentSettings }
  /** The main process's answer to a "terminal" request. */
  | { type: "terminalReply"; id: number; result: unknown }
  /** terminALL is closing: background runs are stopped, then "shutdownDone" is posted. */
  | { type: "shutdown" };

/** What the dashboard's thread posts back. */
export type FromDashboard =
  | { type: "state"; state: DashboardState }
  | { type: "answer"; id: number; reply: QueryReply<QueryKind> }
  /** A session needs the user: post this macOS notification. */
  | { type: "notify"; notice: SessionNotice }
  | { type: "agentReply"; id: number; reply: unknown }
  /** An agent types into one of the app's terminals, or reads its screen: answer with "terminalReply". */
  | { type: "terminal"; id: number; op: TerminalOp }
  | { type: "shutdownDone" };
