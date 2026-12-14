import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TerminalChannel } from "@shared/terminal";
import type { TerminalService } from "./terminals";

// Electron as far as the terminal handlers use it: what they register, the window a sender belongs to and the
// folder picker.
const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
  calls: [] as string[],
  window: null as object | null,
  picked: { canceled: false, filePaths: [] as string[] },
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      electron.handlers.set(channel, handler);
    },
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      electron.listeners.set(channel, listener);
    },
  },
  BrowserWindow: {
    fromWebContents: () => {
      electron.calls.push("fromWebContents");
      return electron.window;
    },
  },
  dialog: {
    showOpenDialog: async (window: unknown, options: unknown) => {
      electron.calls.push("showOpenDialog");
      expect(window).toBe(electron.window);
      expect(options).toEqual({ title: "Open a session in", properties: ["openDirectory", "createDirectory"] });
      return electron.picked;
    },
  },
}));

const { registerTerminalIpc } = await import("./terminalIpc");

const OWN = "app://own/index.html";
const isOwnPage = (url: string) => url === OWN;
const own = { senderFrame: { url: OWN }, sender: {} };
const foreign = { senderFrame: { url: "https://elsewhere.example/" }, sender: {} };
const missing = { senderFrame: null, sender: {} };

function fakeTerminals() {
  const calls: unknown[][] = [];
  const terminals = {
    open: (...args: unknown[]) => calls.push(["open", ...args]),
    write: (...args: unknown[]) => calls.push(["write", ...args]),
    resize: (...args: unknown[]) => calls.push(["resize", ...args]),
    close: (...args: unknown[]) => calls.push(["close", ...args]),
  } as unknown as TerminalService;
  return { terminals, calls };
}

const handler = (channel: string) => electron.handlers.get(channel)!;
const listener = (channel: string) => electron.listeners.get(channel)!;

describe("the terminals' handlers for the window", () => {
  let calls: unknown[][];
  let urls: string[];

  beforeEach(() => {
    electron.handlers.clear();
    electron.listeners.clear();
    electron.calls = [];
    electron.window = {};
    electron.picked = { canceled: false, filePaths: [] };
    const fake = fakeTerminals();
    calls = fake.calls;
    urls = [];
    registerTerminalIpc(fake.terminals, (url) => {
      urls.push(url);
      return isOwnPage(url);
    });
  });

  it("answers open and the folder picker, and listens for writing, resizing and closing", () => {
    expect([...electron.handlers.keys()].sort()).toEqual([TerminalChannel.chooseFolder, TerminalChannel.open].sort());
    expect([...electron.listeners.keys()].sort())
      .toEqual([TerminalChannel.close, TerminalChannel.resize, TerminalChannel.write].sort());
  });

  it("opens, writes to, resizes and closes terminals for its own page", async () => {
    const size = { cols: 80, rows: 24 };
    expect(await handler(TerminalChannel.open)(own, "t1", size, { agent: "claude" })).toBeUndefined();
    listener(TerminalChannel.write)(own, "t1", "ls\r");
    listener(TerminalChannel.resize)(own, "t1", { cols: 100, rows: 30 });
    listener(TerminalChannel.close)(own, "t1");
    expect(calls).toEqual([
      ["open", "t1", size, { cwd: undefined, agent: "claude" }],
      ["write", "t1", "ls\r"],
      ["resize", "t1", { cols: 100, rows: 30 }],
      ["close", "t1"],
    ]);
    expect(urls).toEqual([OWN, OWN, OWN, OWN]);
  });

  it("ignores every request from a page that isn't its own", async () => {
    expect(await handler(TerminalChannel.open)(foreign, "t1", { cols: 80, rows: 24 }, {})).toBeUndefined();
    listener(TerminalChannel.write)(foreign, "t1", "rm -rf ~\r");
    listener(TerminalChannel.resize)(foreign, "t1", { cols: 1, rows: 1 });
    listener(TerminalChannel.close)(foreign, "t1");
    expect(calls).toEqual([]);
  });

  it("checks a sender without a frame as an empty address, and ignores it", async () => {
    expect(await handler(TerminalChannel.open)(missing, "t1", { cols: 80, rows: 24 }, {})).toBeUndefined();
    listener(TerminalChannel.write)(missing, "t1", "x");
    listener(TerminalChannel.resize)(missing, "t1", { cols: 80, rows: 24 });
    listener(TerminalChannel.close)(missing, "t1");
    expect(await handler(TerminalChannel.chooseFolder)(missing)).toBeNull();
    expect(calls).toEqual([]);
    expect(urls).toEqual(["", "", "", "", ""]);
  });

  it("turns ids and typed text into strings, and passes sizes on as they came", () => {
    const odd = { cols: "wide", rows: -1 };
    void handler(TerminalChannel.open)(own, 7, odd, undefined);
    listener(TerminalChannel.write)(own, 7, 42);
    listener(TerminalChannel.write)(own, null, undefined);
    listener(TerminalChannel.resize)(own, 7, odd);
    listener(TerminalChannel.close)(own, 7);
    expect(calls).toEqual([
      ["open", "7", odd, { cwd: undefined, agent: undefined }],
      ["write", "7", "42"],
      ["write", "null", "undefined"],
      ["resize", "7", odd],
      ["close", "7"],
    ]);
  });

  it("opens with only what a launch may hold: a real folder, a known agent and a session id or job", () => {
    const folder = mkdtempSync(join(tmpdir(), "terminal-ipc-"));
    const open = handler(TerminalChannel.open);
    const id = "3f2a9c1e-7b4d-4e8a-9f00-1234567890ab";
    const size = { cols: 80, rows: 24 };
    void open(own, "a", size, { cwd: folder, agent: "codex", resume: id, task: "github-sign-in", extra: 1 });
    void open(own, "b", size, { cwd: "relative/path", agent: "nobody", resume: id });
    void open(own, "c", size, { cwd: join(folder, "missing"), task: "github-sign-out" });
    void open(own, "d", size, { agent: "claude", resume: "x; rm -rf ~" });
    void open(own, "e", size, { task: "anything" });
    void open(own, "f", size, "not an object");
    void open(own, "g", size, null);
    expect(calls).toEqual([
      ["open", "a", size, { cwd: folder, agent: "codex", resume: id }],
      ["open", "b", size, { cwd: undefined, agent: undefined }],
      ["open", "c", size, { cwd: undefined, task: "github-sign-out" }],
      ["open", "d", size, { cwd: undefined, agent: "claude" }],
      ["open", "e", size, { cwd: undefined, agent: undefined }],
      ["open", "f", size, { cwd: undefined, agent: undefined }],
      ["open", "g", size, { cwd: undefined, agent: undefined }],
    ]);
  });

  it("returns the folder picked in the window's picker", async () => {
    electron.picked = { canceled: false, filePaths: ["/Users/someone/code", "/second"] };
    expect(await handler(TerminalChannel.chooseFolder)(own)).toBe("/Users/someone/code");
    expect(electron.calls).toEqual(["fromWebContents", "showOpenDialog"]);
  });

  it("returns nothing when the picker is cancelled or picks nothing", async () => {
    electron.picked = { canceled: true, filePaths: ["/ignored"] };
    expect(await handler(TerminalChannel.chooseFolder)(own)).toBeNull();
    electron.picked = { canceled: false, filePaths: [] };
    expect(await handler(TerminalChannel.chooseFolder)(own)).toBeNull();
  });

  it("finds the sender's window before checking the sender, and shows no picker to a stranger or without a window", async () => {
    expect(await handler(TerminalChannel.chooseFolder)(foreign)).toBeNull();
    expect(electron.calls).toEqual(["fromWebContents"]);
    electron.calls = [];
    electron.window = null;
    expect(await handler(TerminalChannel.chooseFolder)(own)).toBeNull();
    expect(electron.calls).toEqual(["fromWebContents"]);
  });
});
