// The dashboard's own thread: it reads the sessions every second and posts what the window shows, so reading
// transcripts never holds up the terminals in the main process.
import type { ProgramStatus } from "./programStatus";
import { AGENT_IDS, AGENTS } from "@shared/agents";
import { placesOf, type Workspace } from "@shared/workspaces";
import { GitPanel, REAL_READERS } from "./git/panel";
import { GitActions } from "./git/actions";
import { demoGitHub } from "./github/demo";
import { ghClient } from "./github/gh";
import { GitHubService } from "./github/service";
import { agentAccounts, demoAccounts } from "./agent/accounts";
import type { Executables } from "./agent/runs";
import { CLI_DIRS, cliEnv, draftsDir, findCli, spawnCli } from "./agent/cli";
import { tmpdir } from "node:os";
import { basename as baseName } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { startAgentWorker } from "./agent/agentWorker";
import { agentAction } from "./agent/agentActions";
import { dashboardOn } from "./dashboardOn";
import type { DashboardOptions } from "@shared/dashboard";
import { dashboardView } from "./dashboardView";
import { GitRoots } from "./git/root";
import { Notifier } from "./notifications/notifier";
import { DEFAULT_SETTINGS, type CoreSettings } from "./settings";
import { SessionTags } from "./tags/sessionTags";
import { Tags } from "./tags/tags";
import { sourcesFor } from "./sources";
import { FileFinder } from "./explorer/findFiles";
import { terminalsByTty, type ShellProcess } from "./terminalLinks";
import { answer } from "./queries";
import { ChangeLists } from "./queries/changes";
import type { PendingAnswers } from "./queries/questions";
import type { ViewServices } from "./queries/views";
import { SessionQuestions } from "./questions/watch";
import { RecentWork } from "./recent/recentWork";
import { demoCloser, systemCloser } from "./queries/closeSession";
import type { DashboardInit, FromDashboard, ToDashboard } from "./workerProtocol";

const REFRESH_MS = 1000;

const init = (workerData ?? {}) as Partial<DashboardInit>;
const sources = sourcesFor(init.demo);          // this Mac, or the demo's made-up world
const { home } = sources;
// one object shared by everything that reads the settings: a change in Settings is copied into it
const settings: CoreSettings = { ...DEFAULT_SETTINGS, ...init.settings };
let shells: ShellProcess[] = [];
let screens: Record<string, string> = {};
let programs: Record<string, ProgramStatus> = {};
let terminalOnTty = new Map<string, string>();      // tty -> the app's terminal on it
// only the app's own terminals can be read; a session elsewhere shows without its screen
const screenOf = (tty: string): string | undefined => {
  const id = terminalOnTty.get(tty);
  return sources.screen(tty) ?? (id === undefined ? undefined : screens[id]);
};
const dashboard = dashboardOn(sources, settings, screenOf, init.prices, undefined, (tty) => programs[terminalOnTty.get(tty) ?? ""] ?? null);
const git = new GitRoots(home);
const tags = new SessionTags(new Tags(init.tagsPath ?? null), dashboard, (cwd) => git.projectOf(cwd));
const send = (message: FromDashboard) => parentPort?.postMessage(message);
const notifier = new Notifier((notice) => send({ type: "notify", notice }));
let options: DashboardOptions = { includeClosed: false, feedFor: null };
const questions = new SessionQuestions();
const recent = new RecentWork(git, () => settings.historyHours);
const pending: PendingAnswers = new Map();
const gitPanel = new GitPanel({
  git, folders: () => workspaces.flatMap(placesOf), sessionFolders: () => dashboard.sessions.map((s) => s.cwd).filter(Boolean),
}, init.demo ? { ...REAL_READERS, info: (root) => ({ ...REAL_READERS.info(root), github: `acme/${baseName(root)}` }) } : REAL_READERS);
// GitHub through the user's own gh sign-in (the demo's is made up); gh and the git it runs are found even when the
// app was opened from the Finder, whose PATH is short
const ghPath = [process.env.PATH ?? "", ...CLI_DIRS.map((d) => d.replace(/^~/, home)), "/usr/bin", "/bin"].filter(Boolean).join(":");
const githubClient = init.demo ? demoGitHub() : ghClient(findCli("gh", ghPath, home), spawnCli({ ...cliEnv(process.env), PATH: ghPath }), home);
const github = new GitHubService((id) => gitPanel.repo(id), githubClient);
const gitActions = new GitActions();
const executables = init.agent?.executables
  ?? Object.fromEntries(AGENT_IDS.map((a) => [a, findCli(AGENTS[a].command, ghPath, home) ?? (AGENTS[a].installs ? AGENTS[a].command : "")])) as Executables;
const accounts = init.demo ? demoAccounts : agentAccounts(executables, spawnCli(cliEnv(process.env)), draftsDir(tmpdir()));
const views: ViewServices = {
  git, questions, recent, pending, changes: new ChangeLists(), screens: () => screens,
  get historyHours() { return settings.historyHours; },
};

// The agents: they type only into the app's own terminals, through the main process
const agents = startAgentWorker({
  init: init.agent, demo: Boolean(init.demo), home, dashboard, git, settings, terminalOnTty: () => terminalOnTty,
  ttyProcesses: sources.ttyProcesses, terminalFolders: () => sources.workingDirs(shells.map((t) => t.pid)), workspaceFolders: () => workspaceFolders, postTerminal: (id, op) => send({ type: "terminal", id, op }),
  notify: (notice) => send({ type: "notify", notice }), github: githubClient,
});

let workspaces: Workspace[] = [];
const fileFinder = new FileFinder();
let workspaceFolders: string[] = [];

function post(): void {
  const state = dashboardView(dashboard, git, settings.feedWindow, Date.now() / 1000, options, terminalOnTty, tags.chipsOf(),
    { recent, questions });
  parentPort?.postMessage({ type: "state",
    state: { ...state, agent: agents.service.summary(), agentNotices: agents.service.takeNotices() } });
}

function refresh(): void {
  terminalOnTty = terminalsByTty(shells, sources.processes);
  const now = Date.now() / 1000;
  sources.tick(now);
  dashboard.refresh(now);
  const runs = agents.service.chat.runSessions();         // a background run's question and end are told on its card
  for (const s of agents.service.agents.helpers?.sessions() ?? []) runs.add(s);   // a helper's are told on its agent
  notifier.send(notifier.check(dashboard.sessions.filter((s) => !runs.has(s.sid)), now, settings), settings);
  const problem = tags.tick(now);
  if (problem) console.warn(problem);
  questions.refresh(dashboard.sessions, screenOf);
  try {
    agents.service.tick();
    agents.checkPlans();
  } catch (error) {                             // never stops the refresh: the next one tries again
    console.warn("Agents:", error);
  }
  post();
  recent.refresh(dashboard.sessions, now);      // git and the disk, when due: shown with the next refresh
  setTimeout(refresh, REFRESH_MS);
}

/** Queries that change what the window shows: tags, and the feed lines for what terminALL typed or answered. */
const changesState = (kind: string) => kind.startsWith("tag") || kind === "noteSent" || kind === "answerResult";

parentPort?.on("message", (message: ToDashboard) => {
  if (message.type === "query") {
    void answer(message.kind, message.args as never,
      { dashboard, now: Date.now() / 1000, terminalOnTty, shells, home, tags, views, agent: agents.service,
        closer: init.demo ? demoCloser : systemCloser, gitPanel, github, accounts, gitActions, fileFinder, workspaces: () => workspaces })
      .then((reply) => {
        parentPort?.postMessage({ type: "answer", id: message.id, reply });
        if (changesState(message.kind)) post();           // the sessions table and the feed show it at once
      });
    return;
  }
  if (message.type === "agent") {
    void agentAction(agents.service, message.kind, message.args).then((reply) => send({ type: "agentReply", id: message.id, reply }));
    return;
  }
  if (message.type === "terminalReply") return agents.requests.answered(message.id, message.result);
  if (message.type === "agentSettings") return agents.service.updateSettings(message.settings);
  if (message.type === "shutdown") {
    void agents.service.shutdown().finally(() => send({ type: "shutdownDone" }));
    return;
  }
  if (message.type === "workspaces") {
    workspaces = message.workspaces;
    workspaceFolders = workspaces.flatMap((w) => w.folders);
    return;
  }
  if (message.type === "settings") Object.assign(settings, message.settings);
  else if (message.type === "options") options = message.options;
  else if (message.type === "shells") {
    shells = message.shells;
    terminalOnTty = terminalsByTty(shells, sources.processes);
  } else if (message.type === "screens") {
    screens = message.screens;
    programs = message.programs;
    return;                                     // read on the next refresh
  }
  post();
});

refresh();
