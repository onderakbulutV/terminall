import { ipcMain } from "electron";
import type { Worker } from "node:worker_threads";
import { DashboardChannel, type DashboardOptions, type DashboardState } from "@shared/dashboard";
import type { FromDashboard, ToDashboard } from "../core/workerProtocol";
import createDashboardWorker from "../core/worker?nodeWorker";

/** Runs the dashboard on its own thread and passes what it posts to the window. */
export class DashboardService {
  private worker: Worker | null = null;

  constructor(private readonly show: (state: DashboardState) => void) {}

  start(isOwnPage: (url: string) => boolean): void {
    this.worker = createDashboardWorker({});
    this.worker.on("message", (message: FromDashboard) => {
      if (message.type === "state") this.show(message.state);
    });
    this.worker.on("error", (error) => console.error("The dashboard stopped:", error));
    ipcMain.on(DashboardChannel.options, (event, options: DashboardOptions) => {
      if (isOwnPage(event.senderFrame?.url ?? "")) this.send({ type: "options", options: validOptions(options) });
    });
  }

  /** The app's terminals, so the dashboard can tell which session runs in which. */
  setShells(shells: { id: string; pid: number }[]): void {
    this.send({ type: "shells", shells });
  }

  stop(): void {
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
  };
}
