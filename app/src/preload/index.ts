import { UpdateChannel, type UpdateApi, type UpdateState } from "@shared/updates";
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { AGENT_ACTIONS, AgentChannel, type AgentApi } from "@shared/agent";
import type { AgentInstall } from "@shared/agentInstalls";
import { AgentSetupChannel, type AgentSetupApi } from "@shared/agentSetup";
import { CommandBarChannel, type CommandBarApi } from "@shared/commandBar";
import { CommandChannel, type AppCommand, type CommandApi } from "@shared/commands";
import { DashboardChannel, type DashboardApi, type DashboardState } from "@shared/dashboard";
import { LibraryChannel, type LibraryApi } from "@shared/library";
import { NotificationChannel, type NoticeTarget, type NotificationApi } from "@shared/notifications";
import { QueryChannel, type QueryApi } from "@shared/queries";
import { AnswerChannel, type AnswerApi } from "@shared/questions";
import { SettingsChannel, type SettingsApi } from "@shared/settings";
import { VoiceChannel, type VoiceApi } from "@shared/voice";
import { WindowChannel, type WindowApi } from "@shared/windowState";
import { ChatChannel, type ChatApi, type ChatState } from "@shared/chat";
import { TabLayoutChannel, type TabLayoutApi } from "@shared/tabLayout";
import { FilesChannel, type FilesApi } from "@shared/files";
import { WorkspaceChannel, type Workspace, type WorkspacesApi } from "@shared/workspaces";
import { TerminalChannel, type TerminalApi } from "@shared/terminal";

function listen<T extends unknown[]>(channel: string, listener: (...args: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as T));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const terminals: TerminalApi = {
  open: (id, size, launch) => ipcRenderer.invoke(TerminalChannel.open, id, size, launch),
  chooseFolder: () => ipcRenderer.invoke(TerminalChannel.chooseFolder),
  write: (id, data) => ipcRenderer.send(TerminalChannel.write, id, data),
  resize: (id, size) => ipcRenderer.send(TerminalChannel.resize, id, size),
  close: (id) => ipcRenderer.send(TerminalChannel.close, id),
  onData: (listener) => listen<[string, string]>(TerminalChannel.data, listener),
  onExit: (listener) => listen<[string, number]>(TerminalChannel.exit, listener),
};

const commands: CommandApi = {
  onCommand: (listener) => listen<[AppCommand]>(CommandChannel, listener),
};

const dashboard: DashboardApi = {
  onState: (listener) => listen<[DashboardState]>(DashboardChannel.state, listener),
  setOptions: (options) => ipcRenderer.send(DashboardChannel.options, options),
};

const voice: VoiceApi = {
  start: (locale) => ipcRenderer.invoke(VoiceChannel.start, locale),
  state: (id) => ipcRenderer.invoke(VoiceChannel.state, id),
  stop: (id) => ipcRenderer.invoke(VoiceChannel.stop, id),
  cancel: (id) => ipcRenderer.invoke(VoiceChannel.cancel, id),
  options: () => ipcRenderer.invoke(VoiceChannel.options),
};

const queries: QueryApi = {
  query: (kind, args) => ipcRenderer.invoke(QueryChannel, kind, args),
};

const settings: SettingsApi = {
  load: () => ipcRenderer.invoke(SettingsChannel.load),
  save: (next) => ipcRenderer.invoke(SettingsChannel.save, next),
  playSound: (name) => ipcRenderer.send(SettingsChannel.playSound, name),
  testNotification: () => ipcRenderer.invoke(SettingsChannel.testNotification),
};

const agentSetup: AgentSetupApi = {
  versions: () => ipcRenderer.invoke(AgentSetupChannel.versions),
  installed: () => ipcRenderer.invoke(AgentSetupChannel.installed),
  builtin: () => ipcRenderer.invoke(AgentSetupChannel.builtin),
  installs: () => ipcRenderer.invoke(AgentSetupChannel.installs),
  install: (agent) => ipcRenderer.invoke(AgentSetupChannel.install, agent),
  cancelInstall: (agent) => ipcRenderer.invoke(AgentSetupChannel.cancelInstall, agent),
  onInstalls: (listener) => listen<[AgentInstall[]]>(AgentSetupChannel.installs, listener),
};

const notifications: NotificationApi = {
  onShowSession: (listener) => listen<[NoticeTarget]>(NotificationChannel.showSession, listener),
};

const answers: AnswerApi = {
  answer: (request) => ipcRenderer.invoke(AnswerChannel, request),
};

const library: LibraryApi = {
  view: () => ipcRenderer.invoke(LibraryChannel.view),
  save: (entry) => ipcRenderer.invoke(LibraryChannel.save, entry),
  remove: (id) => ipcRenderer.invoke(LibraryChannel.remove, id),
  preview: (id, values) => ipcRenderer.invoke(LibraryChannel.preview, id, values),
  stage: (id, values, sid) => ipcRenderer.invoke(LibraryChannel.stage, id, values, sid),
  presets: (tabs) => ipcRenderer.invoke(LibraryChannel.presets, tabs),
  presetFromOpen: (name, tabs) => ipcRenderer.invoke(LibraryChannel.presetFromOpen, name, tabs),
  presetDelete: (id) => ipcRenderer.invoke(LibraryChannel.presetDelete, id),
  presetPlan: (id, tabs) => ipcRenderer.invoke(LibraryChannel.presetPlan, id, tabs),
};

const commandBar: CommandBarApi = {
  run: (text, sid) => ipcRenderer.invoke(CommandBarChannel.run, text, sid),
  confirm: (sid) => ipcRenderer.invoke(CommandBarChannel.confirm, sid),
  cancel: () => ipcRenderer.invoke(CommandBarChannel.cancel),
  complete: (text, sid) => ipcRenderer.invoke(CommandBarChannel.complete, text, sid),
  restart: () => ipcRenderer.send(CommandBarChannel.restart),
};

/** The agents: one method per call, each answered by the dashboard's thread. */
const agent = Object.fromEntries(AGENT_ACTIONS.map((kind) =>
  [kind, (args: unknown) => ipcRenderer.invoke(AgentChannel.action, kind, args)])) as AgentApi;

const workspaces: WorkspacesApi = {
  load: () => ipcRenderer.invoke(WorkspaceChannel.load),
  save: (list) => ipcRenderer.invoke(WorkspaceChannel.save, list),
  onChange: (listener) => listen<[{ workspaces: Workspace[]; problem: string }]>(WorkspaceChannel.load, listener),
};

const windowState: WindowApi = {
  isFullScreen: () => ipcRenderer.invoke(WindowChannel.isFullScreen),
  isDemo: () => ipcRenderer.invoke(WindowChannel.isDemo),
  onFullScreen: (listener) => listen<[boolean]>(WindowChannel.fullScreen, listener),
};

const chat: ChatApi = {
  start: (options) => ipcRenderer.invoke(ChatChannel.start, options),
  send: (id, text) => ipcRenderer.invoke(ChatChannel.send, id, text),
  answer: (id, permission, allow) => ipcRenderer.invoke(ChatChannel.answer, id, permission, allow),
  interrupt: (id) => ipcRenderer.invoke(ChatChannel.interrupt, id),
  close: (id) => ipcRenderer.invoke(ChatChannel.close, id),
  forget: (id) => ipcRenderer.invoke(ChatChannel.forget, id),
  list: () => ipcRenderer.invoke(ChatChannel.list),
  onState: (listener) => listen<[ChatState]>(ChatChannel.state, listener),
};

const updates: UpdateApi = {
  state: () => ipcRenderer.invoke(UpdateChannel.state),
  check: () => ipcRenderer.invoke(UpdateChannel.check),
  download: () => ipcRenderer.invoke(UpdateChannel.download),
  restart: () => ipcRenderer.send(UpdateChannel.restart),
  onState: (listener) => listen<[UpdateState]>(UpdateChannel.state, listener),
};

const files: FilesApi = {
  setUnsaved: (count) => ipcRenderer.send(FilesChannel.unsaved, count),
};

const tabLayout: TabLayoutApi = {
  load: () => ipcRenderer.invoke(TabLayoutChannel.load),
  save: (layout) => ipcRenderer.send(TabLayoutChannel.save, layout),
};

contextBridge.exposeInMainWorld("terminall", {
  terminals, commands, dashboard, voice, queries, settings, agentSetup, notifications, answers, library, commandBar, agent, workspaces, windowState, chat, tabLayout, files, updates,
});
