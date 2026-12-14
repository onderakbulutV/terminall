import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { DashboardChannel, type DashboardOptions } from "@shared/dashboard";
import { QueryChannel, type QueryKind, type QueryReply } from "@shared/queries";

type IsOwnPage = (url: string) => boolean;

/** Whether a message comes from the app's own page (a sender without a frame doesn't). */
function fromOwnPage(isOwnPage: IsOwnPage, event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return isOwnPage(event.senderFrame?.url ?? "");
}

/** Lets the window ask the dashboard's thread, and only from the app's own page. */
export function registerQueryIpc(isOwnPage: IsOwnPage,
  query: (kind: QueryKind, args: unknown) => Promise<QueryReply<QueryKind>>): void {
  ipcMain.handle(QueryChannel, (event, kind: unknown, args: unknown) =>
    fromOwnPage(isOwnPage, event) && typeof kind === "string"
      ? query(kind as QueryKind, args)
      : { ok: false, error: "Queries are only for terminALL's own window." });
}

/** Passes on what the window chooses to see, from the app's own page only and as the dashboard takes it. */
export function registerOptionsIpc(isOwnPage: IsOwnPage, setOptions: (options: DashboardOptions) => void): void {
  ipcMain.on(DashboardChannel.options, (event, options: DashboardOptions) => {
    if (fromOwnPage(isOwnPage, event)) setOptions(validOptions(options));
  });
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
