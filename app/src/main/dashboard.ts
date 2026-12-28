import type { Workspace } from "@shared/workspaces";
import type { Worker } from "node:worker_threads";
import type { DashboardState } from "@shared/dashboard";
import type { SessionNotice } from "@shared/notifications";
import type { QueryKind, QueryReply } from "@shared/queries";
import type { ProgramStatus } from "../core/programStatus";
import type { CoreSettings } from "../core/settings";
import type { DashboardInit, FromDashboard, ToDashboard } from "../core/workerProtocol";
import createDashboardWorker from "../core/worker?nodeWorker";
import { registerOptionsIpc, registerQueryIpc } from "./dashboardIpc";

const SCREEN_MS = 1000;

/** Runs the dashboard on its own thread and passes what it posts to the window. */
export class DashboardService {
  private worker: Worker | null = null;
  private screenTimer: ReturnType<typeof setInterval> | null = null;
  private nextQuery = 1;
  private screens: () => Record<string, string> = () => ({});
  private programs: () => Record<string, ProgramStatus> = () => ({});
  private readonly waiting = new Map<number, (reply: QueryReply<QueryKind>) => void>();
  private readonly listeners: ((message: FromDashboard) => void)[] = [];

  constructor(
    private readonly show: (state: DashboardState) => void,
    private readonly notify: (notice: SessionNotice) => void = () => {},
  ) {}

  /** `screens`: what each of the app's terminals shows (sent to the dashboard every second), and `programs`
   *  what the program in each says of itself. `init`: the settings, prices and tags file it starts with. */
  start(isOwnPage: (url: string) => boolean, screens: () => Record<string, string>, init?: DashboardInit,
    programs: () => Record<string, ProgramStatus> = () => ({})): void {
    this.worker = createDashboardWorker({ workerData: init });
    this.screens = screens;
    this.programs = programs;
    this.screenTimer = setInterval(() => this.sendScreens(), SCREEN_MS);
    this.worker.on("message", (message: FromDashboard) => {
      for (const listener of this.listeners) listener(message);
      if (message.type === "state") this.show(message.state);
      else if (message.type === "notify") this.notify(message.notice);
      else if (message.type === "answer") {
        this.waiting.get(message.id)?.(message.reply);
        this.waiting.delete(message.id);
      }
    });
    registerQueryIpc(isOwnPage, (kind, args) => this.query(kind, args));
    this.worker.on("error", (error) => console.error("The dashboard stopped:", error));
    registerOptionsIpc(isOwnPage, (options) => this.send({ type: "options", options }));
  }

  /** Everything the dashboard's thread posts, for a service beside it (the agents). */
  listen(listener: (message: FromDashboard) => void): void {
    this.listeners.push(listener);
  }

  get running(): boolean {
    return this.worker !== null;
  }

  /** Tells the dashboard's thread something (dropped while it isn't running). */
  post(message: ToDashboard): void {
    this.send(message);
  }

  /** The app's terminals, so the dashboard can tell which session runs in which. */
  setShells(shells: { id: string; pid: number }[]): void {
    this.send({ type: "shells", shells });
  }

  /** The workspaces' folders, so the agents count them as projects. */
  setWorkspaces(workspaces: Workspace[]): void {
    this.send({ type: "workspaces", workspaces });
  }

  /** New settings from the window's Settings (they apply from the next refresh). */
  setSettings(settings: CoreSettings): void {
    this.send({ type: "settings", settings });
  }

  /** Asks the dashboard's thread; the answer comes back with the same id. */
  query(kind: QueryKind, args: unknown): Promise<QueryReply<QueryKind>> {
    if (!this.worker) return Promise.resolve({ ok: false, error: "The dashboard isn't running." });
    const id = this.nextQuery++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.send({ type: "query", id, kind, args });
    });
  }

  /** A query that reads the terminals' screens as they are now (answering a question checks the screen first). */
  queryFresh(kind: QueryKind, args: unknown): Promise<QueryReply<QueryKind>> {
    this.sendScreens();                                          // the thread handles messages in order
    return this.query(kind, args);
  }

  stop(): void {
    if (this.screenTimer) clearInterval(this.screenTimer);
    void this.worker?.terminate();
    this.worker = null;
  }

  private sendScreens(): void {
    this.send({ type: "screens", screens: this.screens(), programs: this.programs() });
  }

  private send(message: ToDashboard): void {
    this.worker?.postMessage(message);
  }
}
