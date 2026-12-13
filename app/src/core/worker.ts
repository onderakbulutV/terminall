// The dashboard's own thread: it reads the sessions every second and posts what the window shows, so reading
// transcripts never holds up the terminals in the main process.
import { parentPort, workerData } from "node:worker_threads";
import { dashboardOn } from "./dashboardOn";
import type { DashboardOptions } from "@shared/dashboard";
import { dashboardView } from "./dashboardView";
import { GitRoots } from "./git/root";
import { Notifier } from "./notifications/notifier";
import { DEFAULT_SETTINGS, type CoreSettings } from "./settings";
import { SessionTags } from "./tags/sessionTags";
import { Tags } from "./tags/tags";
import { sourcesFor } from "./sources";
import { terminalsByTty, type ShellProcess } from "./terminalLinks";
import { answer } from "./queries";
import { ChangeLists } from "./queries/changes";
import type { PendingAnswers } from "./queries/questions";
import type { ViewServices } from "./queries/views";
import { SessionQuestions } from "./questions/watch";
import { RecentWork } from "./recent/recentWork";
import type { DashboardInit, FromDashboard, ToDashboard } from "./workerProtocol";

const REFRESH_MS = 1000;

const init = (workerData ?? {}) as Partial<DashboardInit>;
const sources = sourcesFor(init.demo);          // this Mac, or the demo's made-up world
const { home } = sources;
// one object shared by everything that reads the settings: a change in Settings is copied into it
const settings: CoreSettings = { ...DEFAULT_SETTINGS, ...init.settings };
let shells: ShellProcess[] = [];
let screens: Record<string, string> = {};
let terminalOnTty = new Map<string, string>();      // tty -> the app's terminal on it
// only the app's own terminals can be read; a session elsewhere shows without its screen
const screenOf = (tty: string): string | undefined => {
  const id = terminalOnTty.get(tty);
  return sources.screen(tty) ?? (id === undefined ? undefined : screens[id]);
};
const dashboard = dashboardOn(sources, settings, screenOf, init.prices);
const git = new GitRoots(home);
const tags = new SessionTags(new Tags(init.tagsPath ?? null), dashboard, (cwd) => git.projectOf(cwd));
const send = (message: FromDashboard) => parentPort?.postMessage(message);
const notifier = new Notifier((notice) => send({ type: "notify", notice }));
let options: DashboardOptions = { includeClosed: false, feedFor: null };
const questions = new SessionQuestions();
const recent = new RecentWork(git, () => settings.historyHours);
const pending: PendingAnswers = new Map();
const views: ViewServices = {
  git, questions, recent, pending, changes: new ChangeLists(), screens: () => screens,
  get historyHours() { return settings.historyHours; },
};

function post(): void {
  const state = dashboardView(dashboard, git, settings.feedWindow, Date.now() / 1000, options, terminalOnTty, tags.chipsOf(),
    { recent, questions });
  parentPort?.postMessage({ type: "state", state });
}

function refresh(): void {
  terminalOnTty = terminalsByTty(shells, sources.processes);
  const now = Date.now() / 1000;
  sources.tick(now);
  dashboard.refresh(now);
  notifier.send(notifier.check(dashboard.sessions, now, settings), settings);
  const problem = tags.tick(now);
  if (problem) console.warn(problem);
  questions.refresh(dashboard.sessions, screenOf);
  post();
  recent.refresh(dashboard.sessions, now);      // git and the disk, when due: shown with the next refresh
  setTimeout(refresh, REFRESH_MS);
}

parentPort?.on("message", (message: ToDashboard) => {
  if (message.type === "query") {
    void answer(message.kind, message.args as never, { dashboard, now: Date.now() / 1000, terminalOnTty, shells, home, tags, views })
      .then((reply) => {
        parentPort?.postMessage({ type: "answer", id: message.id, reply });
        if (message.kind.startsWith("tag")) post();       // the sessions table shows the change at once
      });
    return;
  }
  if (message.type === "settings") Object.assign(settings, message.settings);
  else if (message.type === "options") options = message.options;
  else if (message.type === "shells") {
    shells = message.shells;
    terminalOnTty = terminalsByTty(shells, sources.processes);
  } else if (message.type === "screens") {
    screens = message.screens;
    return;                                     // read on the next refresh
  }
  post();
});

refresh();
