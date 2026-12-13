import { ipcMain } from "electron";
import type { Worker } from "node:worker_threads";
import { DashboardChannel, type DashboardOptions, type DashboardState } from "@shared/dashboard";
import type { SessionNotice } from "@shared/notifications";
import { QueryChannel, type QueryKind, type QueryReply } from "@shared/queries";
import type { CoreSettings } from "../core/settings";
import type { DashboardInit, FromDashboard, ToDashboard } from "../core/workerProtocol";
import createDashboardWorker from "../core/worker?nodeWorker";

const SCREEN_MS = 1000;

/** Runs the dashboard on its own thread and passes what it posts to the window. */
export class DashboardService {
  private worker: Worker | null = null;
  private screenTimer: ReturnType<typeof setInterval> | null = null;
  private nextQuery = 1;
  private screens: () => Record<string, string> = () => ({});
  private readonly waiting = new Map<number, (reply: QueryReply<QueryKind>) => void>();
  private readonly listeners: ((message: FromDashboard) => void)[] = [];

  constructor(
    private readonly show: (state: DashboardState) => void,
    private readonly notify: (notice: SessionNotice) => void = () => {},
  ) {}

  /** `screens`: what each of the app's terminals shows (sent to the dashboard every second). `init`: the
   *  settings, prices and tags file it starts with. */
  start(isOwnPage: (url: string) => boolean, screens: () => Record<string, string>, init?: DashboardInit): void {
    this.worker = createDashboardWorker({ workerData: init });
    this.screens = screens;
    this.screenTimer = setInterval(() => this.send({ type: "screens", screens: screens() }), SCREEN_MS);
    this.worker.on("message", (message: FromDashboard) => {
      for (const listener of this.listeners) listener(message);
      if (message.type === "state") this.show(message.state);
      else if (message.type === "notify") this.notify(message.notice);
      else if (message.type === "answer") {
        this.waiting.get(message.id)?.(message.reply);
        this.waiting.delete(message.id);
      }
    });
    ipcMain.handle(QueryChannel, (event, kind: unknown, args: unknown) =>
      isOwnPage(event.senderFrame?.url ?? "") && typeof kind === "string"
        ? this.query(kind as QueryKind, args)
        : { ok: false, error: "Queries are only for terminALL's own window." });
    this.worker.on("error", (error) => console.error("The dashboard stopped:", error));
    ipcMain.on(DashboardChannel.options, (event, options: DashboardOptions) => {
      if (isOwnPage(event.senderFrame?.url ?? "")) this.send({ type: "options", options: validOptions(options) });
    });
  }

  /** Everything the dashboard's thread posts, for a service beside it (General Agent Chat). */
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

  /** The workspaces' folders, so General Agent Chat counts them as projects. */
  setWorkspaceFolders(folders: string[]): void {
    this.send({ type: "workspaceFolders", folders });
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
    this.send({ type: "screens", screens: this.screens() });     // the thread handles messages in order
    return this.query(kind, args);
  }

  stop(): void {
    if (this.screenTimer) clearInterval(this.screenTimer);
    void this.worker?.terminate();
    this.worker = null;
  }

  private send(message: ToDashboard): void {
    this.worker?.postMessage(message);
  }
}

/** The options as the dashboard takes them, whatever the window sent. */
function validOptions(options: DashboardOptions): DashboardOptions {
  return {
    includeClosed: options?.includeClosed === true,
    feedFor: typeof options?.feedFor === "string" ? options.feedFor : null,
    filesAll: options?.filesAll !== false,
    feedAll: options?.feedAll !== false,
  };
}
