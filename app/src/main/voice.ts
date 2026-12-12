import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import { VoiceChannel } from "@shared/voice";
import { HelperEngine, helperPath } from "../core/voice/helperEngine";
import { pickLocale, voiceOptions } from "../core/voice/options";
import { Voice } from "../core/voice/voice";

/** Voice input for the window: recordings by id, recognised on this Mac by the Swift helper. */
export function registerVoiceIpc(isOwnPage: (url: string) => boolean, savedLocale: () => string): Voice {
  const voice = new Voice({ engine: new HelperEngine(helperPath(app.isPackaged, process.resourcesPath, app.getAppPath())) });
  const fromPage = (event: IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const refused = { error: "Voice input is only for terminALL's own window." };

  ipcMain.handle(VoiceChannel.start, (event, locale: unknown) =>
    fromPage(event) ? voice.start(pickLocale(locale, savedLocale())) : refused);
  ipcMain.handle(VoiceChannel.state, (event, id: unknown) => (fromPage(event) ? voice.state(id) : refused));
  ipcMain.handle(VoiceChannel.stop, (event, id: unknown) => (fromPage(event) ? voice.stop(id) : refused));
  ipcMain.handle(VoiceChannel.cancel, (event, id: unknown) => (fromPage(event) ? voice.cancel(id) : refused));
  ipcMain.handle(VoiceChannel.options, () => voiceOptions());
  return voice;
}
