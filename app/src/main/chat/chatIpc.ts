// Lets the window start Claude chats and talk to them, only from the app's own page; each chat's state goes back to
// the window as it changes.
import { join } from "node:path";
import { app, ipcMain } from "electron";
import { ChatChannel, type ChatStart } from "@shared/chat";
import { ChatService, type StartQuery } from "./chatService";

/** The SDK's query function (loaded when the first chat starts). */
const loadQuery = async (): Promise<StartQuery> => {
  const sdk = await import("@anthropic-ai/claude-agent-sdk");
  return sdk.query as unknown as StartQuery;
};

/** In the packaged app the SDK's executable is unpacked next to the archive, where it can run; in development the SDK
 *  finds it itself. */
const packagedExecutable = (): string => (app.isPackaged
  ? join(`${app.getAppPath()}.unpacked`, "node_modules", "@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude")
  : "");

export function registerChatIpc(isOwnPage: (url: string) => boolean, send: (channel: string, ...args: unknown[]) => void): ChatService {
  const service = new ChatService(loadQuery, (state) => send(ChatChannel.state, state), 50, packagedExecutable());
  const own = (event: Electron.IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const text = (v: unknown) => (typeof v === "string" ? v : "");

  ipcMain.handle(ChatChannel.start, (event, options: unknown) => {
    if (!own(event)) return { error: "Chats are only for terminALL's own window." };
    const o = (typeof options === "object" && options !== null ? options : {}) as Partial<ChatStart>;
    return service.start({ cwd: text(o.cwd), model: text(o.model) || undefined, resume: text(o.resume) || undefined,
      from: text(o.from) || undefined });
  });
  ipcMain.handle(ChatChannel.send, (event, id: unknown, message: unknown) => { if (own(event)) service.send(text(id), text(message)); });
  ipcMain.handle(ChatChannel.answer, (event, id: unknown, permission: unknown, allow: unknown) => {
    if (own(event)) service.answer(text(id), text(permission), allow === true);
  });
  ipcMain.handle(ChatChannel.interrupt, (event, id: unknown) => (own(event) ? service.interrupt(text(id)) : undefined));
  ipcMain.handle(ChatChannel.close, (event, id: unknown) => { if (own(event)) service.close(text(id)); });
  ipcMain.handle(ChatChannel.list, (event) => (own(event) ? service.list() : []));
  return service;
}
