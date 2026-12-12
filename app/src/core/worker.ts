// The dashboard's own thread: it reads the sessions every second and posts what the window shows, so reading
// transcripts never holds up the terminals in the main process.
import { homedir } from "node:os";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { ClaudeSessions, claudeFolders } from "./claude/sessions";
import { Dashboard } from "./dashboard";
import type { DashboardOptions } from "@shared/dashboard";
import { dashboardView } from "./dashboardView";
import { readTail } from "./files";
import { GitRoots } from "./git/root";
import { DEFAULT_SETTINGS } from "./settings";
import { processTable } from "./system/processes";
import { terminalsByTty, type ShellProcess } from "./terminalLinks";
import type { ToDashboard } from "./workerProtocol";

const REFRESH_MS = 1000;

const home = homedir();
const settings = DEFAULT_SETTINGS;
const claude = new ClaudeSessions(claudeFolders(join(home, ".claude")), { read: readTail, processes: processTable, home, settings });
const dashboard = new Dashboard(claude, settings);
const git = new GitRoots(home);
let options: DashboardOptions = { includeClosed: false, feedFor: null };
let shells: ShellProcess[] = [];

function post(): void {
  const terminals = terminalsByTty(shells, processTable);
  const state = dashboardView(dashboard, git, settings.feedWindow, Date.now() / 1000, options, terminals);
  parentPort?.postMessage({ type: "state", state });
}

function refresh(): void {
  dashboard.refresh(Date.now() / 1000);
  post();
  setTimeout(refresh, REFRESH_MS);
}

parentPort?.on("message", (message: ToDashboard) => {
  if (message.type === "options") options = message.options;
  else if (message.type === "shells") shells = message.shells;
  post();
});

refresh();
