// Lets the window start chats with the coding agents and talk to them, only from the app's own page; each chat's state
// goes back to the window as it changes.
import { spawn } from "node:child_process";
import { CHAT_AGENTS, isChatAgent, type ChatAgent } from "@shared/agents";
import type { DriverFactory } from "@shared/agentHost";
import { app, ipcMain } from "electron";
import { ChatChannel, type ChatStart } from "@shared/chat";
import { FileChatArchive } from "./chatArchive";
import { ChatService } from "./chatService";
import { claudeEngine, loadClaudeSdk } from "../../core/drivers/claude/claudeEngine";
import { gitToolOptions } from "./claude/gitServer";
import { toolLabel, type Ask } from "./claude/gitTools";
import { codexEngine, serverWire } from "../../core/drivers/codex/codexEngine";
import { grokEngine } from "../../core/drivers/grok/grokEngine";
import { grokWire } from "../../core/drivers/grok/grokWire";
import { askProject } from "../../core/drivers/askProject";
import { needsCli } from "../../core/drivers/needsCli";
import { projectTrust } from "../../core/drivers/projectTrust";
import { cliEnv } from "../../core/agent/cli";
import type { Agent } from "@shared/terminal";

/** `kept`: the file the chats are kept in between runs; `executable`: where each agent runs from; `ask`: the
 *  dashboard's queries, for the chats' Git tools; `trusted`: where the projects' commands you allowed are kept, with the agents. */
export function registerChatIpc(isOwnPage: (url: string) => boolean, send: (channel: string, ...args: unknown[]) => void, kept: string,
  executable: (agent: Agent) => string, ask?: Ask, trusted = ""): ChatService {
  const gitTools = async (cwd: string) => (ask ? gitToolOptions(await import("@anthropic-ai/claude-agent-sdk"), ask, cwd) : {});
  const version = app.getVersion();
  const drivers: Record<ChatAgent, DriverFactory> = {
    claude: claudeEngine(loadClaudeSdk, { executable: executable("claude"), extra: gitTools, label: toolLabel }),
    codex: codexEngine(serverWire(executable("codex")), version),
    grok: grokEngine(grokWire(executable("grok"), (command, args, cwd) => spawn(command, args, { cwd, env: cliEnv(process.env), stdio: "pipe" })), version),
  };
  const trust = projectTrust(trusted);
  const engines = Object.fromEntries(CHAT_AGENTS.map((a) => [a, needsCli(a, executable(a), askProject(a, drivers[a], trust))])) as typeof drivers;
  const service = new ChatService(engines, (state) => send(ChatChannel.state, state), 50, new FileChatArchive(kept));
  const own = (event: Electron.IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");
  const text = (v: unknown) => (typeof v === "string" ? v : "");

  ipcMain.handle(ChatChannel.start, (event, options: unknown) => {
    if (!own(event)) return { error: "Chats are only for terminALL's own window." };
    const o = (typeof options === "object" && options !== null ? options : {}) as Partial<ChatStart>;
    if (!isChatAgent(o.agent)) return { error: "terminALL can't chat with that agent." };
    return service.start({ agent: o.agent, cwd: text(o.cwd), model: text(o.model) || undefined, resume: text(o.resume) || undefined,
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
