// The app: the window, its terminals, the dashboard's thread and everything the page calls (main/index.ts starts
// it unless the command line asks for a one-off job).
import type { Updates } from "./updates";
import { registerUpdates } from "./updatesIpc";
import { AGENT_IDS, isPackaged } from "@shared/agents";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, net, type MessageBoxSyncOptions } from "electron";
import { AgentSetupChannel } from "@shared/agentSetup";
import { FilesChannel } from "@shared/files";
import { spawn } from "node-pty";
import { CommandChannel } from "@shared/commands";
import { DashboardChannel } from "@shared/dashboard";
import { NotificationChannel, type NoticeTarget } from "@shared/notifications";
import { WindowChannel } from "@shared/windowState";
import { trustPath } from "../core/drivers/projectTrust";
import { registerChatIpc } from "./chat/chatIpc";
import { registerTabLayoutIpc, TabLayoutStore } from "./tabLayout";
import type { ChatService } from "./chat/chatService";
import { windowBackground } from "../core/config/windowSettings";
import { cliEnv, ownPath } from "../core/agent/cli";
import type { Executables } from "../core/agent/runs";
import { AgentClis } from "./agentClis";
import { defaultAgentSetup, registerAgentSetupIpc } from "./agentSetup";
import { registerAnswerIpc } from "./answerIpc";
import { taskCommand, TerminalChannel } from "@shared/terminal";
import { CommandBarService } from "./commandBar";
import { registerCommandBarIpc } from "./commandBarIpc";
import { agentPaths, registerAgentIpc, type AgentIpc } from "./agentIpc";
import { DashboardService } from "./dashboard";
import { startDemo } from "./demo";
import { DemoTerminal } from "../core/demo/terminal";
import { registerTerminalIpc } from "./terminalIpc";
import { LibraryService, libraryPaths } from "./library";
import { registerLibraryIpc } from "./libraryIpc";
import { loginShell } from "./loginShell";
import { buildMenu } from "./menu";
import { Notices } from "./notifications";
import { openSource } from "./openSource";
import { Screens } from "./screens";
import { registerSettingsIpc } from "./settings/ipc";
import { configHomeFor } from "./paths";
import { settingsPaths, SettingsStore } from "./settings/store";
import { registerVoiceIpc } from "./voice";
import { registerWorkspaceIpc, WorkspaceStore } from "./workspaces";
import { TerminalService, type SpawnPty } from "./terminals";
import { createMainWindow, isOwnPage } from "./window";

/** Starts terminALL with its window. */
export function startApp(): void {
  let window: BrowserWindow | null = null;

  // demo mode: made-up sessions in a temporary folder that stands in for the home folder (removed at quit)
  const demo = startDemo(process.argv, process.env);

  const executables = (): Executables => Object.fromEntries(AGENT_IDS.map((a) =>
    [a, isPackaged(a) ? clis.executable(a) : ownPath(a, cliEnv(process.env).PATH ?? "", home)])) as Executables;

  const spawnShell: SpawnPty = ({ cols, rows }, cwd) => {
    if (demo) return new DemoTerminal(cwd ?? demo.projects, cols);
    const shell = loginShell();
    return spawn(shell.file, shell.args,
      { name: "xterm-256color", cols, rows, cwd: cwd ?? shell.cwd, env: shell.env });
  };

  const send = (channel: string, ...args: unknown[]) => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args);
  };

  const home = demo?.home ?? homedir();
  const configHome = configHomeFor(demo);
  const settings = new SettingsStore(settingsPaths(home, configHome));
  const clis = new AgentClis({ root: join(configHome, "agent-clis"), home, path: process.env.PATH ?? "", demo: Boolean(demo),
    fetch: (url, options) => net.fetch(url, options), changed: (installs) => send(AgentSetupChannel.installs, installs) });

  /** A clicked notification: the window comes to the front and shows that session. */
  function showSession(target: NoticeTarget): void {
    if (!window) {
      openWindow();
      window!.webContents.once("did-finish-load", () => send(NotificationChannel.showSession, target));
      return;
    }
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    send(NotificationChannel.showSession, target);
  }

  const notices = new Notices(showSession);

  const dashboard = new DashboardService((state) => send(DashboardChannel.state, state), (notice) => {
    if (!demo) notices.show(notice);             // the demo's sessions post no notifications
  });

  const screens = new Screens();

  const isFolder = (path: string) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const openSessionSource = openSource(dashboard);
  const library = new LibraryService(libraryPaths(home, configHome), home, openSessionSource);
  const commandBar = new CommandBarService({ home, isDir: isFolder, row: openSessionSource.row });

  const terminals = new TerminalService(spawnShell, {
    data: (id, data) => send(TerminalChannel.data, id, data),
    exit: (id, exitCode) => send(TerminalChannel.exit, id, exitCode),
    changed: () => dashboard.setShells(terminals.shells()),
  }, screens, 5, (task) => (demo                  // output is gathered for 5 ms and sent as one
    ? "echo 'The demo signs nothing in or out.'"
    : taskCommand(task, executables())));

  let chats: ChatService | null = null;
  const tabLayout = new TabLayoutStore(join(configHome, "tabs.json"));

  /** Ends what the page had open: its tabs are kept as they are first, then its terminals and chats close. */
  function teardownPageSessions(): void {
    tabLayout.freeze();
    terminals.closeAll();
    chats?.closeAll();
  }

  let unsavedFiles = 0;
  let closeConfirmed = false;
  // asked before anything closes: a cancelled quit must leave the terminals running
  const mayCloseUnsaved = (): boolean => {
    if (!unsavedFiles || closeConfirmed) return true;
    const ask: MessageBoxSyncOptions = { type: "warning",
      message: unsavedFiles === 1 ? "A file has unsaved changes." : `${unsavedFiles} files have unsaved changes.`,
      detail: "Close terminALL and lose them?", buttons: ["Cancel", "Close without saving"], defaultId: 0, cancelId: 0 };
    const choice = window ? dialog.showMessageBoxSync(window, ask) : dialog.showMessageBoxSync(ask);
    closeConfirmed = choice === 1;
    return closeConfirmed;
  };

  function openWindow(): void {
    window = createMainWindow(windowBackground(settings.current));
    closeConfirmed = false;
    window.on("close", (event) => {
      if (!mayCloseUnsaved()) event.preventDefault();
    });
    // the page's terminals end with it (a reload or a closed window leaves no shell behind)
    window.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) teardownPageSessions();
    });
    window.on("closed", () => {
      teardownPageSessions();
      window = null;
    });
    // the page lays out its top-left corner by it: the window buttons are hidden in full screen
    window.on("enter-full-screen", () => send(WindowChannel.fullScreen, true));
    window.on("leave-full-screen", () => send(WindowChannel.fullScreen, false));
  }

  /** What the page calls that needs no dashboard thread yet: the window's state, terminals, tabs, chats, the
   *  Library and the command bar. */
  function registerPageServices(): void {
    ipcMain.handle(WindowChannel.isFullScreen, () => Boolean(window?.isFullScreen()));
    ipcMain.handle(WindowChannel.isDemo, () => Boolean(demo));
    ipcMain.on(FilesChannel.unsaved, (event, count: unknown) => {
      if (isOwnPage(event.senderFrame?.url ?? "")) unsavedFiles = Number.isInteger(count) && (count as number) > 0 ? (count as number) : 0;
    });
    registerTerminalIpc(terminals, isOwnPage);
    registerTabLayoutIpc(tabLayout, isOwnPage);
    chats = registerChatIpc(isOwnPage, send, join(configHome, "chats.json"), (agent) => executables()[agent],
      (kind, args) => dashboard.query(kind, args) as never, trustPath(agentPaths(settings.paths.window).inboxPath));
    registerLibraryIpc(library, isOwnPage);
    registerCommandBarIpc(commandBar, isOwnPage, () => {
      app.relaunch();
      app.quit();                    // quits as usual (before-quit closes the terminals), then starts again
    });
  }

  app.whenReady().then(() => {
    // the packaged app has its icon in its bundle; while developing, the Dock shows it too
    if (!app.isPackaged) app.dock?.setIcon(join(app.getAppPath(), "build", "icon.png"));
    registerPageServices();
    dashboard.start(isOwnPage, () => screens.texts(), { settings: settings.core(), prices: settings.prices(),
      tagsPath: settings.paths.tags, demo, agent: { settings: settings.current.agent, ...agentPaths(settings.paths.window),
        executables: executables(),
        version: app.getVersion() } }, () => screens.programs());
    // after the dashboard's thread is up: it gets the folders at once
    registerWorkspaceIpc(new WorkspaceStore(join(dirname(settings.paths.window), "workspaces.json")), isOwnPage,
      (workspaces) => dashboard.setWorkspaces(workspaces));
    agentIpc = registerAgentIpc({ dashboard, screens: () => screens.texts(),
      terminals: { isOpen: (id) => terminals.shells().some((t) => t.id === id), write: (id, data) => terminals.write(id, data) } },
    isOwnPage);
    registerAnswerIpc({ queryFresh: (kind, args) => dashboard.queryFresh(kind, args), write: (id, data) => terminals.write(id, data) },
      isOwnPage);
    registerSettingsIpc(settings, home, isOwnPage, notices, () => {
      dashboard.setSettings(settings.core());
      agentIpc?.setSettings(settings.current.agent);
    });
    const agentSetup = defaultAgentSetup(home, () => settings.current.agent.language, clis, Boolean(demo));
    registerAgentSetupIpc(isOwnPage, agentSetup);
    const voice = registerVoiceIpc(isOwnPage, () => settings.current.voice_locale, Boolean(demo));
    app.on("before-quit", () => voice.close());
    updates = registerUpdates({ isOwnPage, send, demo: Boolean(demo), automatic: () => settings.current.check_updates,
      quit: (then) => { if (mayCloseUnsaved()) void stopRuns().finally(then); } });
    Menu.setApplicationMenu(buildMenu((command) => send(CommandChannel, command)));
    openWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) openWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  let agentIpc: AgentIpc | null = null;
  let updates: Updates | null = null;
  let runsStopped = false;
  /** Background runs end first: nobody would see what they ask. */
  function stopRuns(): Promise<void> {
    if (!agentIpc || runsStopped) return Promise.resolve();
    runsStopped = true;
    return agentIpc.shutdown();
  }
  app.on("before-quit", (event) => {
    if (!mayCloseUnsaved()) return event.preventDefault();
    if (agentIpc && !runsStopped) {
      event.preventDefault();
      void stopRuns().finally(() => app.quit());
      return;
    }
    updates?.stop();
    teardownPageSessions();
    dashboard.stop();
  });
}
