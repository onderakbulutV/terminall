import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { SettingsChannel, type SaveReply, type SettingsView } from "@shared/settings";
import type { Notices } from "../notifications";
import { playSound } from "../sounds";
import type { SettingsStore } from "./store";
import { settingsView } from "./view";

/** Settings for the window, and only from the app's own page. `saved` runs after each successful save. */
export function registerSettingsIpc(
  store: SettingsStore, home: string, isOwnPage: (url: string) => boolean, notices: Notices, saved: () => void,
): void {
  const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const refused = { error: "Settings are only for terminALL's own window." };

  ipcMain.handle(SettingsChannel.load, (event): SettingsView | typeof refused =>
    fromPage(event) ? settingsView(store, home) : refused);
  ipcMain.handle(SettingsChannel.save, (event, data: unknown): SaveReply => {
    if (!fromPage(event)) return refused;
    const result = store.save(data);
    if (!("error" in result)) saved();
    return result;
  });
  ipcMain.on(SettingsChannel.playSound, (event, name: unknown) => {
    if (fromPage(event)) playSound(name);
  });
  ipcMain.handle(SettingsChannel.testNotification, (event) =>
    fromPage(event) ? notices.test(store.core().notifySound) : { sent: false, reason: refused.error });
}
