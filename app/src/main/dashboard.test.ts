import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardChannel, type DashboardState } from "@shared/dashboard";
import type { SessionNotice } from "@shared/notifications";
import { QueryChannel } from "@shared/queries";
import type { FromDashboard, ToDashboard } from "../core/workerProtocol";

// One log for everything start() wires up, in the order it does it: the worker's events and the window's channels.
const fake = vi.hoisted(() => ({
  log: [] as string[],
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
  workers: [] as FakeWorker[],
}));

interface FakeWorker {
  workerData: unknown;
  posted: ToDashboard[];
  events: Map<string, (value: unknown) => void>;
  terminated: number;
  on(event: string, listener: (value: unknown) => void): void;
  postMessage(message: ToDashboard): void;
  terminate(): Promise<number>;
}

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      fake.log.push(`ipcMain.handle ${channel}`);
      fake.handlers.set(channel, handler);
    },
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      fake.log.push(`ipcMain.on ${channel}`);
      fake.listeners.set(channel, listener);
    },
  },
}));

vi.mock("../core/worker?nodeWorker", () => ({
  default: (options: { workerData: unknown }) => {
    const worker: FakeWorker = {
      workerData: options.workerData,
      posted: [],
      events: new Map(),
      terminated: 0,
      on(event, listener) {
        fake.log.push(`worker.on ${event}`);
        this.events.set(event, listener);
      },
      postMessage(message) {
        this.posted.push(message);
      },
      terminate() {
        this.terminated++;
        return Promise.resolve(0);
      },
    };
    fake.workers.push(worker);
    return worker;
  },
}));

const { DashboardService } = await import("./dashboard");

const OWN = "app://own/index.html";
const isOwnPage = (url: string) => url === OWN;
const own = { senderFrame: { url: OWN } };
const foreign = { senderFrame: { url: "https://elsewhere.example/" } };
const missing = {};

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

function setup(screens: () => Record<string, string> = () => ({ t1: "$ " })) {
  const shown: DashboardState[] = [];
  const notices: SessionNotice[] = [];
  const service = new DashboardService((state) => shown.push(state), (notice) => notices.push(notice));
  service.start(isOwnPage, screens, { settings: { refresh: 1 } } as never);
  const worker = fake.workers.at(-1)!;
  const receive = (message: FromDashboard) => worker.events.get("message")!(message);
  return { service, worker, shown, notices, receive };
}

beforeEach(() => {
  fake.log = [];
  fake.handlers.clear();
  fake.listeners.clear();
  fake.workers = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("starting the dashboard's thread", () => {
  it("starts the worker with its init, then wires the replies, queries, errors and options in that order", () => {
    const { service, worker } = setup();
    expect(worker.workerData).toEqual({ settings: { refresh: 1 } });
    expect(service.running).toBe(true);
    expect(fake.log).toEqual([
      "worker.on message",
      `ipcMain.handle ${QueryChannel}`,
      "worker.on error",
      `ipcMain.on ${DashboardChannel.options}`,
    ]);
    expect(QueryChannel).toBe("dashboard:query");
    expect(DashboardChannel.options).toBe("dashboard:options");
  });

  it("isn't running before start or after stop", () => {
    const service = new DashboardService(() => {});
    expect(service.running).toBe(false);
    service.start(isOwnPage, () => ({}));
    expect(service.running).toBe(true);
    service.stop();
    expect(service.running).toBe(false);
    expect(fake.workers[0].terminated).toBe(1);
  });

  it("logs a worker error", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker } = setup();
    const problem = new Error("boom");
    worker.events.get("error")!(problem);
    expect(error).toHaveBeenCalledWith("The dashboard stopped:", problem);
  });
});

describe("the terminals' screens", () => {
  it("sends what the terminals show every second, read afresh each time, and stops with the dashboard", () => {
    let n = 0;
    const { service, worker } = setup(() => ({ t1: `screen ${++n}` }));
    expect(worker.posted).toEqual([]);
    vi.advanceTimersByTime(999);
    expect(worker.posted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(worker.posted).toEqual([{ type: "screens", screens: { t1: "screen 1" }, programs: {} }]);
    vi.advanceTimersByTime(2000);
    expect(worker.posted).toEqual([
      { type: "screens", screens: { t1: "screen 1" }, programs: {} },
      { type: "screens", screens: { t1: "screen 2" }, programs: {} },
      { type: "screens", screens: { t1: "screen 3" }, programs: {} },
    ]);
    service.stop();
    vi.advanceTimersByTime(5000);
    expect(worker.posted).toHaveLength(3);
    expect(n).toBe(3);
  });

  it("sends the screens as they are now right before a fresh query", () => {
    let n = 0;
    const { service, worker } = setup(() => ({ t1: `screen ${++n}` }));
    void service.queryFresh("row", { sid: "s1" });
    expect(worker.posted).toEqual([
      { type: "screens", screens: { t1: "screen 1" }, programs: {} },
      { type: "query", id: 1, kind: "row", args: { sid: "s1" } },
    ]);
  });
});

describe("queries", () => {
  it("numbers queries from 1 and answers each with its own reply, in whatever order they come", async () => {
    const { service, worker, receive } = setup();
    const first = service.query("row", { sid: "a" });
    const second = service.query("openNow", {});
    const third = service.query("row", { sid: "c" });
    expect(worker.posted.map((m) => m.type === "query" && m.id)).toEqual([1, 2, 3]);
    receive({ type: "answer", id: 3, reply: { ok: true, result: "three" } as never });
    receive({ type: "answer", id: 99, reply: { ok: true, result: "nobody" } as never });     // no such query
    receive({ type: "answer", id: 1, reply: { ok: false, error: "one" } });
    receive({ type: "answer", id: 3, reply: { ok: true, result: "again" } as never });       // already answered
    receive({ type: "answer", id: 2, reply: { ok: true, result: "two" } as never });
    expect(await first).toEqual({ ok: false, error: "one" });
    expect(await second).toEqual({ ok: true, result: "two" });
    expect(await third).toEqual({ ok: true, result: "three" });
  });

  it("refuses at once while the dashboard isn't running, and drops what it would send", async () => {
    const screens = vi.fn(() => ({}));
    const service = new DashboardService(() => {});
    expect(await service.query("row", { sid: "a" })).toEqual({ ok: false, error: "The dashboard isn't running." });
    expect(await service.queryFresh("row", { sid: "a" })).toEqual({ ok: false, error: "The dashboard isn't running." });
    service.post({ type: "shutdown" });
    service.setShells([]);
    service.start(isOwnPage, screens);
    service.stop();
    expect(await service.query("row", { sid: "a" })).toEqual({ ok: false, error: "The dashboard isn't running." });
    expect(await service.queryFresh("row", { sid: "a" })).toEqual({ ok: false, error: "The dashboard isn't running." });
    expect(screens).toHaveBeenCalledTimes(1);            // a fresh query still reads the screens after stop
    expect(fake.workers[0].posted).toEqual([]);
  });

  it("leaves a query unanswered when the dashboard stops before it replies", async () => {
    const { service } = setup();
    let settled = false;
    void service.query("row", { sid: "a" }).then(() => { settled = true; });
    service.stop();
    await flush();
    await flush();
    expect(settled).toBe(false);
  });

  it("answers the window's queries from its own page only, with a kind that is a string", async () => {
    const { worker, receive } = setup();
    const handle = fake.handlers.get(QueryChannel)!;
    const refusal = { ok: false, error: "Queries are only for terminALL's own window." };
    expect(handle(foreign, "row", { sid: "a" })).toEqual(refusal);
    expect(handle(missing, "row", { sid: "a" })).toEqual(refusal);
    expect(handle(own, 42, { sid: "a" })).toEqual(refusal);
    expect(handle(own, undefined, undefined)).toEqual(refusal);
    expect(worker.posted).toEqual([]);
    const reply = handle(own, "anything", { any: "args" }) as Promise<unknown>;
    expect(worker.posted).toEqual([{ type: "query", id: 1, kind: "anything", args: { any: "args" } }]);
    receive({ type: "answer", id: 1, reply: { ok: true, result: 1 } as never });
    expect(await reply).toEqual({ ok: true, result: 1 });
  });
});

describe("what the thread posts", () => {
  it("passes every message to the listeners first, then shows states and notifies", () => {
    const order: string[] = [];
    const service = new DashboardService(() => order.push("show"), () => order.push("notify"));
    service.listen((m) => order.push(`first ${m.type}`));
    service.listen((m) => order.push(`second ${m.type}`));
    service.start(isOwnPage, () => ({}));
    const receive = fake.workers[0].events.get("message")!;
    receive({ type: "state", state: {} });
    receive({ type: "notify", notice: {} });
    receive({ type: "shutdownDone" });
    expect(order).toEqual([
      "first state", "second state", "show",
      "first notify", "second notify", "notify",
      "first shutdownDone", "second shutdownDone",
    ]);
  });

  it("shows each state and passes each notice on", () => {
    const { shown, notices, receive } = setup();
    receive({ type: "state", state: { n: 1 } as never });
    receive({ type: "notify", notice: { title: "done" } as never });
    expect(shown).toEqual([{ n: 1 }]);
    expect(notices).toEqual([{ title: "done" }]);
  });

  it("ignores notices when it was given nowhere to send them", () => {
    new DashboardService(() => {}).start(isOwnPage, () => ({}));
    expect(() => fake.workers[0].events.get("message")!({ type: "notify", notice: {} })).not.toThrow();
  });
});

describe("telling the thread", () => {
  it("posts shells, workspace folders, settings and anything else as they are", () => {
    const { service, worker } = setup();
    service.setShells([{ id: "t1", pid: 10 }]);
    service.setWorkspaces([{ id: "w", name: "W", folders: ["/code/a"] }]);
    service.setSettings({ x: 1 } as never);
    service.post({ type: "shutdown" });
    expect(worker.posted).toEqual([
      { type: "shells", shells: [{ id: "t1", pid: 10 }] },
      { type: "workspaces", workspaces: [{ id: "w", name: "W", folders: ["/code/a"] }] },
      { type: "settings", settings: { x: 1 } },
      { type: "shutdown" },
    ]);
  });
});

describe("the window's options", () => {
  const sendOptions = (event: unknown, options: unknown) => fake.listeners.get(DashboardChannel.options)!(event, options);

  it("takes options from its own page only", () => {
    const { worker } = setup();
    sendOptions(foreign, { includeClosed: true });
    sendOptions(missing, { includeClosed: true });
    expect(worker.posted).toEqual([]);
    sendOptions(own, { includeClosed: true, feedFor: "s1", filesAll: false, feedAll: false });
    expect(worker.posted).toEqual([
      { type: "options", options: { includeClosed: true, feedFor: "s1", filesAll: false, feedAll: false } },
    ]);
  });

  it("fills in the defaults and keeps only values of the right kind", () => {
    const { worker } = setup();
    const defaults = { includeClosed: false, feedFor: null, filesAll: true, feedAll: true };
    sendOptions(own, undefined);
    sendOptions(own, null);
    sendOptions(own, "nonsense");
    sendOptions(own, {});
    sendOptions(own, { includeClosed: "yes", feedFor: 7, filesAll: 0, feedAll: null, extra: true });
    sendOptions(own, { includeClosed: 1, feedFor: "", filesAll: "false", feedAll: false });
    expect(worker.posted.map((m) => m.type === "options" && m.options)).toEqual([
      defaults, defaults, defaults, defaults, defaults,
      { includeClosed: false, feedFor: "", filesAll: true, feedAll: false },
    ]);
  });
});
