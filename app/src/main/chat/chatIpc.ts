// Lets the window start chats (Claude Code or Codex) and talk to them, only from the app's own page; each chat's state
// goes back to the window as it changes.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app, ipcMain } from "electron";
import { ChatChannel, type ChatAgent, type ChatStart } from "@shared/chat";
import { FileChatArchive } from "./chatArchive";
import { ChatService } from "./chatService";
import { newerCli } from "../../core/agent/newerCli";
import { claudeEngine, loadClaudeSdk } from "../../core/drivers/claude/claudeEngine";
import { gitToolOptions } from "./claude/gitServer";
import { toolLabel, type Ask } from "./claude/gitTools";
import { codexEngine, serverWire } from "../../core/drivers/codex/codexEngine";

/** A package's file, unpacked next to the archive in the packaged app, where an executable can run. */
const modules = (...parts: string[]): string => join(app.isPackaged ? `${app.getAppPath()}.unpacked` : app.getAppPath(), "node_modules", ...parts);
/** A field of a shipped package's package.json, "" when it can't be read. */
function packageField(field: string, ...parts: string[]): string {
  try {
    const value = (JSON.parse(readFileSync(modules(...parts, "package.json"), "utf8")) as Record<string, unknown>)[field];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

/** Decided once, so everything in one run of the app uses the same copy. */
function once(decide: () => string): () => string {
  let path: string | null = null;
  return () => (path ??= decide());
}
const pick = (name: string, path: string, version: string) => newerCli(name, { path, version }, process.env.PATH ?? "", homedir());

/** Claude Code's executable: the one from the SDK's package for this Mac, or the user's own when it is newer. */
export const claudeExecutable = once(() => pick("claude",
  modules("@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude"),
  packageField("claudeCodeVersion", "@anthropic-ai", "claude-agent-sdk")));
/** Codex's executable: the one from the package that ships it for this Mac, or the user's own when it is newer. */
export const codexExecutable = once(() => pick("codex",
  modules("@openai", `codex-${process.platform}-${process.arch}`, "vendor", CODEX_TRIPLE, "bin", "codex"),
  packageField("version", "@openai", `codex-${process.platform}-${process.arch}`)));
const CODEX_TRIPLE = `${process.arch === "arm64" ? "aarch64" : "x86_64"}-apple-darwin`;

/** `kept`: the file the chats are kept in between runs; `ask`: the dashboard's queries, for the chats' Git tools. */
export function registerChatIpc(isOwnPage: (url: string) => boolean, send: (channel: string, ...args: unknown[]) => void, kept: string,
  ask?: Ask): ChatService {
  const gitTools = async (cwd: string) => (ask ? gitToolOptions(await import("@anthropic-ai/claude-agent-sdk"), ask, cwd) : {});
  const service = new ChatService({
    claude: claudeEngine(loadClaudeSdk, { executable: claudeExecutable(), extra: gitTools, label: toolLabel }),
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
