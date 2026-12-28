import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationChannel } from "@shared/notifications";
import { TerminalChannel } from "@shared/terminal";

// startApp with every collaborator replaced by a fake that writes to one log, so the order of what it does when the
// app is ready, when the page goes away and when the app quits can be read off in one list.
const fake = vi.hoisted(() => ({
  log: [] as string[],
  appListeners: [] as { event: string; listener: (event?: unknown) => void }[],
  windows: [] as FakeWindow[],
  sent: [] as unknown[][],
  notify: null as null | ((target: unknown) => void),
  publish: null as null | ((workspaces: { folders: string[] }[]) => void),
  restart: null as null | (() => void),
  shutdown: null as null | (() => void),
  library: null as unknown,
  commandBar: null as null | { row: unknown },
  source: null as null | { row: unknown },
  paths: {} as Record<string, string>,
  terminalEvents: null as null | { data: (id: string, data: string) => void; changed: () => void },
}));

interface FakeWindow {
  webContents: { events: Map<string, (detail: unknown) => void>; on: (e: string, f: (d: unknown) => void) => void;
    once: (e: string, f: () => void) => void; send: (...args: unknown[]) => void };
  events: Map<string, () => void>;
  on: (event: string, listener: () => void) => void;
  isDestroyed: () => boolean;
  minimized: boolean;
  isMinimized: () => boolean;
  restore: () => void;
  show: () => void;
  focus: () => void;
}

vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    getVersion: () => "2.2.0",
    whenReady: () => Promise.resolve(),
    on: (event: string, listener: (event?: unknown) => void) => {
      fake.log.push(`app.on ${event}`);
      fake.appListeners.push({ event, listener });
    },
    quit: () => fake.log.push("app.quit"),
    relaunch: () => fake.log.push("app.relaunch"),
  },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  dialog: {},
  ipcMain: {
    handle: (channel: string) => fake.log.push(`ipcMain.handle ${channel}`),
    on: (channel: string) => fake.log.push(`ipcMain.on ${channel}`),
  },
  net: {},
  Menu: { setApplicationMenu: () => fake.log.push("Menu.setApplicationMenu") },
}));

vi.mock("node-pty", () => ({ spawn: () => { throw new Error("no real shells in tests"); } }));
vi.mock("./demo", () => ({ startDemo: () => null }));
vi.mock("./paths", () => ({ configHomeFor: () => "/config" }));
vi.mock("./loginShell", () => ({ loginShell: () => ({ file: "/bin/zsh", args: [], cwd: "/", env: {} }) }));
vi.mock("./menu", () => ({ buildMenu: () => ({}) }));
vi.mock("../core/config/windowSettings", () => ({ windowBackground: () => "#000000" }));

vi.mock("./settings/store", () => ({
  settingsPaths: () => ({}),
  SettingsStore: class {
    current = { agent: { language: "en" }, voice_locale: "en-US" };
    paths = { tags: "/config/terminall/tags.json", window: "/config/terminall/desktop.json" };
    core = () => ({ core: true });
    prices = () => ({});
  },
}));
vi.mock("./settings/ipc", () => ({ registerSettingsIpc: () => fake.log.push("registerSettingsIpc") }));

vi.mock("./notifications", () => ({
  Notices: class {
    constructor(onClick: (target: unknown) => void) { fake.notify = onClick; }
    show = () => fake.log.push("notices.show");
  },
}));

vi.mock("./dashboard", () => ({
  DashboardService: class {
    constructor(readonly show: unknown, readonly notify: (notice: unknown) => void) {}
    start = () => fake.log.push("dashboard.start");
    stop = () => fake.log.push("dashboard.stop");
    setShells = (shells: unknown) => fake.log.push(`dashboard.setShells ${JSON.stringify(shells)}`);
    setWorkspaces = (list: { folders: string[] }[]) => fake.log.push(`dashboard.setWorkspaces ${list.flatMap((w) => w.folders).join(",")}`);
    setSettings = () => fake.log.push("dashboard.setSettings");
    query = () => Promise.resolve({ ok: true, result: null });
    queryFresh = () => Promise.resolve({ ok: true, result: null });
  },
}));

vi.mock("./screens", () => ({ Screens: class { texts = () => ({}); programs = () => ({}); } }));

vi.mock("./openSource", () => ({
  openSource: () => {
    fake.source = { row: () => null };
    return fake.source;
  },
}));

vi.mock("./library", () => ({
  libraryPaths: () => ({ library: "/l", presets: "/p" }),
  LibraryService: class {
    constructor(_paths: unknown, _home: string, source: unknown) { fake.library = source; }
  },
}));
vi.mock("./libraryIpc", () => ({ registerLibraryIpc: () => fake.log.push("registerLibraryIpc") }));

vi.mock("./commandBar", () => ({
  CommandBarService: class {
    constructor(deps: { row: unknown }) { fake.commandBar = deps; }
  },
}));
vi.mock("./commandBarIpc", () => ({
  registerCommandBarIpc: (_bar: unknown, _isOwnPage: unknown, restart: () => void) => {
    fake.log.push("registerCommandBarIpc");
    fake.restart = restart;
  },
}));

vi.mock("./terminals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./terminals")>()),
  TerminalService: class {
    constructor(_spawn: unknown, events: NonNullable<typeof fake.terminalEvents>) { fake.terminalEvents = events; }
    closeAll = () => fake.log.push("terminals.closeAll");
    shells = () => [{ id: "t1", pid: 1 }];
    write = () => {};
  },
}));

vi.mock("./updatesIpc", () => ({ registerUpdates: () => ({ stop: () => undefined }) }));

vi.mock("./tabLayout", () => ({
  TabLayoutStore: class {
    constructor(path: string) { fake.paths.tabs = path; }
    freeze = () => fake.log.push("tabLayout.freeze");
  },
  registerTabLayoutIpc: () => fake.log.push("registerTabLayoutIpc"),
}));

vi.mock("./chat/chatIpc", () => ({
  registerChatIpc: (_isOwnPage: unknown, _send: unknown, kept: string) => {
    fake.log.push("registerChatIpc");
    fake.paths.chats = kept;
    return { closeAll: () => fake.log.push("chats.closeAll") };
  },
}));
vi.mock("./agentClis", () => ({ AgentClis: class { executable = (agent: string) => `/${agent}`; } }));

vi.mock("./workspaces", () => ({
  WorkspaceStore: class {
    constructor(path: string) { fake.paths.workspaces = path; }
  },
  registerWorkspaceIpc: (_store: unknown, _isOwnPage: unknown, publish: (workspaces: { folders: string[] }[]) => void) => {
    fake.log.push("registerWorkspaceIpc");
    fake.publish = publish;
  },
}));

vi.mock("./agentIpc", () => ({
  agentPaths: () => ({ inboxPath: "/i", typesPath: "/t" }),
  registerAgentIpc: () => {
    fake.log.push("registerAgentIpc");
    return {
      setSettings: () => fake.log.push("agentIpc.setSettings"),
      shutdown: () => {
        fake.log.push("agentIpc.shutdown");
        return new Promise<void>((resolve) => { fake.shutdown = resolve; });
      },
    };
  },
}));
vi.mock("./answerIpc", () => ({ registerAnswerIpc: () => fake.log.push("registerAnswerIpc") }));
vi.mock("./agentSetup", () => ({
  defaultAgentSetup: () => ({}),
  registerAgentSetupIpc: () => fake.log.push("registerAgentSetupIpc"),
}));
vi.mock("./voice", () => ({
  registerVoiceIpc: () => {
    fake.log.push("registerVoiceIpc");
    return { close: () => fake.log.push("voice.close") };
  },
}));

vi.mock("./window", () => ({
  isOwnPage: () => true,
  createMainWindow: () => {
    fake.log.push("createMainWindow");
    const window: FakeWindow = {
      webContents: {
        events: new Map(),
        on(event, listener) { this.events.set(event, listener); },
        once: (event: string) => fake.log.push(`webContents.once ${event}`),
        send: (channel: unknown, ...args: unknown[]) => {
          fake.log.push(`send ${String(channel)}`);
          fake.sent.push([channel, ...args]);
        },
      },
      events: new Map(),
      on(event, listener) { this.events.set(event, listener); },
      isDestroyed: () => false,
      minimized: false,
      isMinimized() { return this.minimized; },
      restore: () => fake.log.push("window.restore"),
      show: () => fake.log.push("window.show"),
      focus: () => fake.log.push("window.focus"),
    };
    fake.windows.push(window);
    return window;
  },
}));

const { startApp } = await import("./app");

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Starts the app and lets whenReady's work run; the log then starts empty. */
async function started() {
  startApp();
  await settle();
  fake.log = [];
  return fake.windows.at(-1)!;
}

function quit(): { prevented: boolean } {
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  for (const { listener } of fake.appListeners.filter((l) => l.event === "before-quit")) listener(event);
  return event;
}

beforeEach(() => {
  fake.log = [];
  fake.appListeners = [];
  fake.windows = [];
  fake.sent = [];
  fake.paths = {};
});

describe("starting the app", () => {
  it("listens for closed windows and quitting before the app is ready", () => {
    startApp();
    expect(fake.log).toEqual(["app.on window-all-closed", "app.on before-quit"]);
  });

  it("registers the page's services, starts the dashboard, then publishes workspaces and opens the window", async () => {
    startApp();
    await settle();
    expect(fake.log).toEqual([
      "app.on window-all-closed",
      "app.on before-quit",
      "ipcMain.handle window:is-full-screen",
      "ipcMain.handle window:is-demo",
      "ipcMain.on files:unsaved",
      `ipcMain.handle ${TerminalChannel.open}`,
      `ipcMain.handle ${TerminalChannel.chooseFolder}`,
      `ipcMain.on ${TerminalChannel.write}`,
      `ipcMain.on ${TerminalChannel.resize}`,
      `ipcMain.on ${TerminalChannel.close}`,
      "registerTabLayoutIpc",
      "registerChatIpc",
      "registerLibraryIpc",
      "registerCommandBarIpc",
      "dashboard.start",
      "registerWorkspaceIpc",
      "registerAgentIpc",
      "registerAnswerIpc",
      "registerSettingsIpc",
      "registerAgentSetupIpc",
      "registerVoiceIpc",
      "app.on before-quit",
      "Menu.setApplicationMenu",
      "createMainWindow",
      "app.on activate",
    ]);
  });

  it("keeps the tabs, chats and workspaces in their files", async () => {
    await started();
    expect(fake.paths).toEqual({
      tabs: "/config/tabs.json",
      chats: "/config/chats.json",
      workspaces: "/config/terminall/workspaces.json",
    });
  });

  it("gives the library and the command bar the same source for what is open", async () => {
    await started();
    expect(fake.library).toBe(fake.source);
    expect(fake.commandBar!.row).toBe(fake.source!.row);
  });

  it("tells the dashboard the workspaces", async () => {
    await started();
    fake.publish!([{ folders: ["/a", "/b"] }, { folders: [] }, { folders: ["/c"] }]);
    expect(fake.log).toEqual(["dashboard.setWorkspaces /a,/b,/c"]);
  });

  it("tells the dashboard the terminals whenever they change, and sends their output to the window", async () => {
    await started();
    fake.terminalEvents!.changed();
    fake.terminalEvents!.data("t1", "hello");
    expect(fake.log).toEqual([`dashboard.setShells [{"id":"t1","pid":1}]`, `send ${TerminalChannel.data}`]);
  });

  it("restarts by relaunching, then quitting", async () => {
    await started();
    fake.restart!();
    expect(fake.log).toEqual(["app.relaunch", "app.quit"]);
  });
});

describe("the page going away", () => {
  const teardown = ["tabLayout.freeze", "terminals.closeAll", "chats.closeAll"];

  it("freezes the tabs, then closes the terminals and the chats when the page navigates away", async () => {
    const window = await started();
    const navigate = window.webContents.events.get("did-start-navigation")!;
    navigate({ isMainFrame: false, isSameDocument: false });
    navigate({ isMainFrame: true, isSameDocument: true });
    expect(fake.log).toEqual([]);
    navigate({ isMainFrame: true, isSameDocument: false });
    expect(fake.log).toEqual(teardown);
    navigate({ isMainFrame: true, isSameDocument: false });
    expect(fake.log).toEqual([...teardown, ...teardown]);
  });

  it("does the same when the window closes, and opens a new window to show a clicked notice", async () => {
    const window = await started();
    window.events.get("closed")!();
    expect(fake.log).toEqual(teardown);
    fake.log = [];
    fake.notify!({ sid: "s1" });
    expect(fake.log).toEqual(["createMainWindow", "webContents.once did-finish-load"]);
  });

  it.each([
    { minimized: true, steps: ["window.restore", "window.show", "window.focus"] },
    { minimized: false, steps: ["window.show", "window.focus"] },
  ])("brings the open window to the front and shows a clicked notice in it (minimized: $minimized)",
    async ({ minimized, steps }) => {
      const window = await started();
      window.minimized = minimized;
      const target = { sid: "s1" };
      fake.notify!(target);
      expect(fake.log).toEqual([...steps, `send ${NotificationChannel.showSession}`]);
      expect(fake.sent).toEqual([[NotificationChannel.showSession, target]]);
      expect(fake.sent[0][1]).toBe(target);
      expect(fake.windows).toEqual([window]);
    });

  it("tells the page when the window enters and leaves full screen", async () => {
    const window = await started();
    window.events.get("enter-full-screen")!();
    window.events.get("leave-full-screen")!();
    expect(fake.log).toEqual(["send window:full-screen", "send window:full-screen"]);
  });
});

describe("quitting", () => {
  it("waits for the background runs to stop, then quits again and closes everything before the dashboard", async () => {
    await started();
    const first = quit();
    expect(first.prevented).toBe(true);
    expect(fake.log).toEqual(["agentIpc.shutdown", "voice.close"]);
    fake.log = [];
    fake.shutdown!();
    await settle();
    expect(fake.log).toEqual(["app.quit"]);
    fake.log = [];
    const second = quit();
    expect(second.prevented).toBe(false);
    expect(fake.log).toEqual(["tabLayout.freeze", "terminals.closeAll", "chats.closeAll", "dashboard.stop", "voice.close"]);
  });

  it("closes what there is at once when it quits before it was ready", async () => {
    startApp();
    fake.log = [];
    const event = quit();
    expect(event.prevented).toBe(false);
    expect(fake.log).toEqual(["tabLayout.freeze", "terminals.closeAll", "dashboard.stop"]);
    await settle();              // lets whenReady's work finish inside this test
  });
});
