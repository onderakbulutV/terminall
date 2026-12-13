import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { CommandBarChannel } from "@shared/commandBar";
import type { CommandBarService } from "./commandBar";

/** Lets the window's command field ask the main process, and only from the app's own page. */
export function registerCommandBarIpc(bar: CommandBarService, isOwnPage: (url: string) => boolean, restart: () => void): void {
  const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const none = { type: "none" } as const;

  ipcMain.handle(CommandBarChannel.run, (event, text: string, sid: string | null) =>
    fromPage(event) ? bar.run(text, sid) : { action: none, pending: null });
  ipcMain.handle(CommandBarChannel.confirm, (event, sid: string | null) =>
    fromPage(event) ? bar.confirm(sid) : { action: none, pending: null });
  ipcMain.handle(CommandBarChannel.cancel, (event) => (fromPage(event) ? bar.cancel() : null));
  ipcMain.handle(CommandBarChannel.complete, (event, text: string, sid: string | null) =>
    fromPage(event) ? bar.complete(text, sid) : []);
  ipcMain.on(CommandBarChannel.restart, (event) => {
    if (fromPage(event)) restart();
  });
}
