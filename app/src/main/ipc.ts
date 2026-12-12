import { BrowserWindow, dialog, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { TerminalChannel, type TerminalSize } from "@shared/terminal";
import { validLaunch, type TerminalService } from "./terminals";

/** Lets the window use the terminals, and only from the app's own page. */
export function registerTerminalIpc(terminals: TerminalService, isOwnPage: (url: string) => boolean): void {
  const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");

  ipcMain.handle(TerminalChannel.open, (event, id: string, size: TerminalSize, launch: unknown) => {
    if (fromPage(event)) terminals.open(String(id), size, validLaunch(launch));
  });
  ipcMain.handle(TerminalChannel.chooseFolder, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!fromPage(event) || !window) return null;
    const result = await dialog.showOpenDialog(window, { title: "Open a session in", properties: ["openDirectory", "createDirectory"] });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.on(TerminalChannel.write, (event, id: string, data: string) => {
    if (fromPage(event)) terminals.write(String(id), String(data));
  });
  ipcMain.on(TerminalChannel.resize, (event, id: string, size: TerminalSize) => {
    if (fromPage(event)) terminals.resize(String(id), size);
  });
  ipcMain.on(TerminalChannel.close, (event, id: string) => {
    if (fromPage(event)) terminals.close(String(id));
  });
}
