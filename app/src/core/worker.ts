// The dashboard's own thread: it reads the sessions every second and posts what the window shows, so reading
// transcripts never holds up the terminals in the main process.
import { homedir } from "node:os";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { ClaudeSessions, claudeFolders } from "./claude/sessions";
import { codexHome } from "./codex/codexHome";
import { CodexSessions } from "./codex/sessions";
import { parseQuestion } from "./questions/parse";
import { Dashboard } from "./dashboard";
import type { DashboardOptions } from "@shared/dashboard";
import { dashboardView } from "./dashboardView";
import { readTail } from "./files";
import { GitRoots } from "./git/root";
import { DEFAULT_SETTINGS } from "./settings";
import { processTable, ttyProcessTable, workingDirs } from "./system/processes";
import { terminalsByTty, type ShellProcess } from "./terminalLinks";
import { answer } from "./queries";
import type { ToDashboard } from "./workerProtocol";

const REFRESH_MS = 1000;

const home = homedir();
const settings = DEFAULT_SETTINGS;
const claude = new ClaudeSessions(claudeFolders(join(home, ".claude")), { read: readTail, processes: processTable, home, settings });
let shells: ShellProcess[] = [];
let screens: Record<string, string> = {};
let terminalOnTty = new Map<string, string>();      // tty -> the app's terminal on it
const codex = settings.codex ? new CodexSessions(codexHome(process.env, home), {
  read: readTail, processes: ttyProcessTable, workingDirs, home, settings, readOtherPrompt: parseQuestion,
  // only the app's own terminals can be read; a codex elsewhere shows without its screen
  screen: (tty) => {
    const id = terminalOnTty.get(tty);
    return id === undefined ? undefined : screens[id];
  },
}) : null;
const dashboard = new Dashboard(claude, settings, codex);
const git = new GitRoots(home);
let options: DashboardOptions = { includeClosed: false, feedFor: null };

function post(): void {
  const state = dashboardView(dashboard, git, settings.feedWindow, Date.now() / 1000, options, terminalOnTty);
  parentPort?.postMessage({ type: "state", state });
}

function refresh(): void {
  terminalOnTty = terminalsByTty(shells, processTable);
  dashboard.refresh(Date.now() / 1000);
  post();
  setTimeout(refresh, REFRESH_MS);
}

parentPort?.on("message", (message: ToDashboard) => {
  if (message.type === "query") {
    void answer(message.kind, message.args as never, { dashboard, now: Date.now() / 1000 })
      .then((reply) => parentPort?.postMessage({ type: "answer", id: message.id, reply }));
    return;
  }
  if (message.type === "options") options = message.options;
  else if (message.type === "shells") {
    shells = message.shells;
    terminalOnTty = terminalsByTty(shells, processTable);
  } else if (message.type === "screens") {
    screens = message.screens;
    return;                                     // read on the next refresh
  }
  post();
});

refresh();
