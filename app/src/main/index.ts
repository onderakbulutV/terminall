import { app, BrowserWindow, Menu } from "electron";
import { spawn } from "node-pty";
import { CommandChannel } from "@shared/commands";
import { DashboardChannel } from "@shared/dashboard";
import { TerminalChannel } from "@shared/terminal";
import { DashboardService } from "./dashboard";
import { registerTerminalIpc } from "./ipc";
import { loginShell } from "./loginShell";
import { buildMenu } from "./menu";
import { Screens } from "./screens";
import { registerVoiceIpc } from "./voice";
import { TerminalService, type SpawnPty } from "./terminals";
import { createMainWindow, isOwnPage } from "./window";

let window: BrowserWindow | null = null;

const spawnShell: SpawnPty = ({ cols, rows }, cwd) => {
  const shell = loginShell();
  return spawn(shell.file, shell.args, { name: "xterm-256color", cols, rows, cwd: cwd ?? shell.cwd, env: shell.env });
};

const send = (channel: string, ...args: unknown[]) => {
  if (window && !window.isDestroyed()) window.webContents.send(channel, ...args);
};

const dashboard = new DashboardService((state) => send(DashboardChannel.state, state));

const screens = new Screens();

const terminals = new TerminalService(spawnShell, {
  data: (id, data) => send(TerminalChannel.data, id, data),
  exit: (id, exitCode) => send(TerminalChannel.exit, id, exitCode),
  changed: () => dashboard.setShells(terminals.shells()),
}, screens);

function openWindow(): void {
  window = createMainWindow();
  // the page's terminals end with it (a reload or a closed window leaves no shell behind)
  window.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) terminals.closeAll();
  });
  window.on("closed", () => {
    terminals.closeAll();
    window = null;
  });
}

app.whenReady().then(() => {
  registerTerminalIpc(terminals, isOwnPage);
  dashboard.start(isOwnPage, () => screens.texts());
  const voice = registerVoiceIpc(isOwnPage, () => "en-US");   // the saved language comes with Settings
  app.on("before-quit", () => voice.close());
  Menu.setApplicationMenu(buildMenu((command) => send(CommandChannel, command)));
  openWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  terminals.closeAll();
  dashboard.stop();
});
