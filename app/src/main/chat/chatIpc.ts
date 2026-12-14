// Lets the window start chats (Claude Code or Codex) and talk to them, only from the app's own page; each chat's state
// goes back to the window as it changes.
import { join } from "node:path";
import { app, ipcMain } from "electron";
import { ChatChannel, type ChatAgent, type ChatStart } from "@shared/chat";
import { FileChatArchive } from "./chatArchive";
import { ChatService } from "./chatService";
import { claudeEngine, type StartQuery } from "./claude/claudeEngine";
import { gitToolOptions } from "./claude/gitServer";
import type { Ask } from "./claude/gitTools";
import { codexEngine, serverWire } from "./codex/codexEngine";

/** The SDKs, loaded when the first chat of each agent starts. */
const loadClaude = async (): Promise<StartQuery> => (await import("@anthropic-ai/claude-agent-sdk")).query as unknown as StartQuery;

/** In the packaged app each agent's executable is unpacked next to the archive, where it can run; in development
 *  Claude's SDK finds its own. */
const unpacked = (...parts: string[]): string => (app.isPackaged ? join(`${app.getAppPath()}.unpacked`, "node_modules", ...parts) : "");
/** Codex's executable, from the package that ships it for this Mac. */
const codexExecutable = (): string => join(app.isPackaged ? `${app.getAppPath()}.unpacked` : app.getAppPath(), "node_modules", "@openai",
  `codex-${process.platform}-${process.arch}`, "vendor", CODEX_TRIPLE, "bin", "codex");
const CODEX_TRIPLE = `${process.arch === "arm64" ? "aarch64" : "x86_64"}-apple-darwin`;

/** `kept`: the file the chats are kept in between runs; `ask`: the dashboard's queries, for the chats' Git tools. */
export function registerChatIpc(isOwnPage: (url: string) => boolean, send: (channel: string, ...args: unknown[]) => void, kept: string,
  ask?: Ask): ChatService {
  const gitTools = async (cwd: string) => (ask ? gitToolOptions(await import("@anthropic-ai/claude-agent-sdk"), ask, cwd) : {});
  const service = new ChatService({
    claude: claudeEngine(loadClaude, unpacked("@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude"), gitTools),
    codex: codexEngine(serverWire(codexExecutable()), app.getVersion()),
  }, (state) => send(ChatChannel.state, state), 50, new FileChatArchive(kept));
  const own = (event: Electron.IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const agent = (v: unknown): ChatAgent => (v === "codex" ? "codex" : "claude");

  ipcMain.handle(ChatChannel.start, (event, options: unknown) => {
    if (!own(event)) return { error: "Chats are only for terminALL's own window." };
    const o = (typeof options === "object" && options !== null ? options : {}) as Partial<ChatStart>;
    return service.start({ agent: agent(o.agent), cwd: text(o.cwd), model: text(o.model) || undefined, resume: text(o.resume) || undefined,
      from: text(o.from) || undefined, workspace: text(o.workspace) || undefined });
  });
  ipcMain.handle(ChatChannel.send, (event, id: unknown, message: unknown) => { if (own(event)) service.send(text(id), text(message)); });
  ipcMain.handle(ChatChannel.answer, (event, id: unknown, permission: unknown, allow: unknown) => {
    if (own(event)) service.answer(text(id), text(permission), allow === true);
  });
  ipcMain.handle(ChatChannel.interrupt, (event, id: unknown) => (own(event) ? service.interrupt(text(id)) : undefined));
  ipcMain.handle(ChatChannel.close, (event, id: unknown) => { if (own(event)) service.close(text(id)); });
  ipcMain.handle(ChatChannel.forget, (event, id: unknown) => { if (own(event)) service.forget(text(id)); });
  ipcMain.handle(ChatChannel.list, (event) => (own(event) ? service.list() : []));
  return service;
}
