import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CommandChannel, type AppCommand, type CommandApi } from "@shared/commands";
import { DashboardChannel, type DashboardApi, type DashboardState } from "@shared/dashboard";
import { QueryChannel, type QueryApi } from "@shared/queries";
import { VoiceChannel, type VoiceApi } from "@shared/voice";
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

contextBridge.exposeInMainWorld("terminall", { terminals, commands, dashboard, voice, queries });
