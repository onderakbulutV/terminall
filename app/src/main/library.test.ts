import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { OpenNow, RowInfo } from "@shared/openNow";
import { tempDir } from "../core/testing/fixtures";
import { LibraryService, libraryPaths } from "./library";

const HOME = "/Users/test";
let dir: string;
let open: OpenNow;
const session = (over: Partial<RowInfo> = {}): RowInfo =>
  ({ sid: "s-1", name: "api-refactor", agent: "claude", cwd: "/tmp", live: true, terminal: "t1", ...over });
const service = (paths: { library: string; presets: string } | null = null) => new LibraryService(paths, HOME, {
  row: async (sid) => [...open.sessions, session({ sid: "s-old", live: false, terminal: null })].find((s) => s.sid === sid) ?? null,
  openNow: async () => open,
});

beforeEach(() => {
  dir = tempDir();
  open = { sessions: [session()], terminals: [] };
});

describe("the Library service", () => {
  it("keeps its files next to config.toml, under $XDG_CONFIG_HOME when it is set", () => {
    expect(libraryPaths(HOME)).toEqual({ library: `${HOME}/.config/terminall/library.json`, presets: `${HOME}/.config/terminall/presets.json` });
    expect(libraryPaths(HOME, "/x").library).toBe("/x/terminall/library.json");
  });

  it("saves, previews and deletes entries", () => {
    const paths = { library: join(dir, "library.json"), presets: join(dir, "presets.json") };
    const lib = service(paths);
    const saved = lib.save({ name: "Tests", kind: "prompt", text: "Run {{what:the tests}} in {{where}}", description: "", steps: [] });
    expect(saved.error).toBeUndefined();
    expect(JSON.parse(readFileSync(paths.library, "utf8")).entries.at(-1).name).toBe("Tests");
    const id = saved.id!;
    expect(lib.preview(id, { where: "api" })).toEqual({ text: "Run the tests in api", missing: [] });
    expect(lib.preview(id, {})).toEqual({ text: "Run the tests in {{where}}", missing: ["where"] });
    expect(lib.save({ name: "", kind: "prompt", text: "x", description: "", steps: [] })).toEqual({ error: "it needs a name" });
    expect(lib.remove(id)).toEqual({});
    expect(lib.remove(id)).toEqual({ error: "No such entry." });
  });

  it("puts a prompt in the message field only for an open session", async () => {
    const lib = service();
    const id = lib.save({ name: "Fix", kind: "prompt", text: "Fix {{thing}}", description: "", steps: [] }).id!;
    expect(await lib.stage(id, {}, "s-1")).toEqual({ error: "Fill in: thing" });
    expect(await lib.stage(id, { thing: "the login" }, "s-1")).toEqual({ text: "Fix the login", target: "api-refactor" });
    expect(await lib.stage(id, { thing: "x" }, "s-old")).toMatchObject({ error: expect.stringContaining("This is a prompt") });
    expect(await lib.stage(id, { thing: "x" }, null)).toMatchObject({ error: expect.stringContaining("This is a prompt") });
    const cmd = lib.save({ name: "ls", kind: "command", text: "ls", description: "", steps: [] }).id!;
    expect(await lib.stage(cmd, {}, "s-1")).toMatchObject({ error: expect.stringContaining("This is a shell command") });
  });

  it("says so when the selected row can't be checked", async () => {
    const lib = new LibraryService(null, HOME, { row: async () => { throw new Error("The dashboard isn't running."); }, openNow: async () => open });
    const id = lib.save({ name: "Fix", kind: "prompt", text: "Fix it", description: "", steps: [] }).id!;
    expect(await lib.stage(id, {}, "s-1")).toEqual({ error: "Couldn't check the selected row: The dashboard isn't running." });
  });

  it("fills a chain's steps for General Agent Chat, and keeps chains out of the message field", async () => {
    const lib = service();
    const chain = lib.view().entries.find((e) => e.kind === "chain")!;
    expect(lib.chain(chain.id, {})).toMatchObject({ steps: [{ agent: "codex", after: -1 }, { agent: "claude" }, { agent: "codex" }] });
    const filled = lib.chain(chain.id, { area: "the parser" });
    expect("steps" in filled && filled.steps[0].text).toContain("Review the parser");
    expect(lib.chain("nope", {})).toEqual({ error: "No such chain." });
    expect(lib.preview(chain.id, {})).toMatchObject({ error: expect.stringContaining("task cards") });
    expect(await lib.stage(chain.id, {}, "s-1")).toMatchObject({ error: expect.stringContaining("task cards") });
  });

  it("tells the files' problems once", () => {
    const lib = service({ library: dir, presets: join(dir, "presets.json") });       // a folder: it can't be read
    expect(lib.view().problems.length).toBe(1);
    expect(lib.view().problems).toEqual([]);
  });
});

describe("project presets", () => {
  it("saves what is open, naming terminals as their tabs, and plans to reuse it", async () => {
    const paths = { library: join(dir, "library.json"), presets: join(dir, "presets.json") };
    const work = join(dir, "work");
    mkdirSync(work);
    open = { sessions: [session({ cwd: work })], terminals: [{ id: "t2", cwd: work }] };
    const lib = service(paths);
    const tabs = [{ id: "t2", label: "Terminal 2" }];
    const saved = await lib.presetFromOpen("Morning", tabs);
    expect(saved.error).toBeUndefined();
    expect(existsSync(paths.presets)).toBe(true);
    const view = await lib.presetsView(tabs);
    expect(view.presets[0]).toMatchObject({ name: "Morning", items: [{ kind: "claude", title: "api-refactor" }, { kind: "terminal", title: "Terminal 2" }] });
    expect(view.plans[saved.id!].map((r) => [r.action, r.key])).toEqual([["reuse", "s-1"], ["reuse", "t2"]]);
    open = { sessions: [], terminals: [] };
    expect(await lib.presetPlan(saved.id!, [])).toMatchObject({ name: "Morning", rows: [{ action: "open" }, { action: "open" }] });
    expect(lib.presetDelete(saved.id!)).toEqual({});
    expect(await lib.presetPlan(saved.id!, [])).toEqual({ error: "No such preset." });
  });

  it("refuses to save when nothing is open", async () => {
    open = { sessions: [], terminals: [] };
    expect(await service().presetFromOpen("x", [])).toEqual({ error: "Nothing is open to save." });
  });
});
