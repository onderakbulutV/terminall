import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import { cleanLayout } from "../config/windowLayout";
import { checkPreset } from "./preset";
import { launchPreset, planPreset, presetFromOpen, type OpenNow } from "./presetPlan";
import { Presets } from "./presets";

const HOME = "/Users/test";
let dir: string;
let folders: { api: string; web: string };
let ids = 0;
const newId = () => `p${++ids}`;

/** One open Claude session in /tmp and one plain terminal there, like the Python tests' world. */
const OPEN: OpenNow = {
  sessions: [{ key: "s-1", agent: "claude", cwd: "/tmp", name: "demo", live: true }],
  terminals: [{ key: "term:ttys005", cwd: "/tmp", label: "api" }],
};

function presetData(layout: unknown = null) {
  return { name: "Morning", items: [
    { folder: "/tmp", kind: "claude", title: "reused" },
    { folder: folders.api, kind: "codex", title: "api codex" },
    { folder: folders.web, kind: "terminal", title: "web shell" },
    { folder: "/no/such/folder", kind: "claude" },
  ], layout };
}

beforeEach(() => {
  dir = tempDir();
  folders = { api: join(dir, "api"), web: join(dir, "web") };
  mkdirSync(folders.api);
  mkdirSync(folders.web);
});

describe("project presets", () => {
  it("plan to reuse, open and skip", () => {
    const preset = checkPreset(presetData(), { home: HOME, newId }).value!;
    const rows = planPreset(preset, OPEN);
    expect(rows.map((r) => [r.action, r.key])).toEqual([["reuse", "s-1"], ["open", undefined], ["open", undefined], ["skip", undefined]]);
    const calls: unknown[] = [];
    const results = launchPreset(rows, preset, (folder, kind, title) => {
      calls.push([folder, kind, title]);
      return { ok: true, result: "term-7" };
    });
    expect(results.map((r) => r.result)).toEqual(["reused", "opened", "opened", "skipped"]);
    expect(calls).toEqual([[folders.api, "codex", "api codex"], [folders.web, "terminal", "web shell"]]);
  });

  it("don't let one failed window stop the others", () => {
    const preset = checkPreset(presetData(), { home: HOME, newId }).value!;
    const results = launchPreset(planPreset(preset, OPEN), preset, (_folder, kind) =>
      kind === "codex" ? { ok: false, result: "the shell wouldn't start" } : { ok: true, result: "term-8" });
    expect(results.map((r) => r.result)).toEqual(["reused", "failed", "opened", "skipped"]);
    expect(results[1].why).toContain("the shell wouldn't start");
  });

  it("bring their layout, and survive a reload", () => {
    const path = join(dir, "presets.json");
    const presets = new Presets(path, { home: HOME, cleanLayout });
    const layout = [{ id: "sessions", x: 0, y: 0, w: 12, h: 6 }, { id: "feed", x: 0, y: 6, w: 12, h: 6 }];
    const preset = presets.check(presetData(layout)).value!;
    expect(presets.put(preset)).toBe("");
    const reloaded = new Presets(path, { home: HOME, cleanLayout });
    expect(reloaded.presets[0].layout).toEqual(layout);
    expect(reloaded.presets[0].name).toBe("Morning");
    expect(reloaded.view()[0]).toMatchObject({ layout: true, items: [{ kind: "claude", kindLabel: "Claude Code", folder: "/tmp" },
      {}, {}, {}] });
  });

  it("can be made of what is open", () => {
    const preset = presetFromOpen("p9", "Now", OPEN, null);
    expect(preset.items.map((i) => [i.kind, i.folder])).toEqual([["claude", "/tmp"], ["terminal", "/tmp"]]);
    expect(planPreset(preset, OPEN).map((r) => r.action)).toEqual(["reuse", "reuse"]);
    expect(presetFromOpen("p10", "\n", OPEN, null).name).toBe("Current windows");
  });

  it("refuse bad items and drop an invalid layout", () => {
    expect(checkPreset({ name: "x", items: [{ folder: "relative/path", kind: "claude" }] }, { home: HOME, newId }).value).toBeNull();
    expect(checkPreset({ name: "x", items: [{ folder: "/tmp", kind: "vim" }] }, { home: HOME, newId }).value).toBeNull();
    const preset = checkPreset(presetData([{ id: "nope" }]), { home: HOME, newId, cleanLayout }).value!;
    expect(preset.layout).toBeNull();
    const home = checkPreset({ name: "x", items: [{ folder: "~/code/../api/", kind: "terminal" }] }, { home: HOME, newId }).value!;
    expect(home.items[0].folder).toBe("/Users/test/api");
  });

  it("keep going past a flawed file", () => {
    const path = join(dir, "presets.json");
    writeFileSync(path, JSON.stringify({ presets: {} }));
    const presets = new Presets(path, { home: HOME });
    expect(presets.view()).toEqual([]);
    expect(presets.problems.some((p) => p.includes("no preset list"))).toBe(true);
    writeFileSync(path, "{broken");
    expect(new Presets(path, { home: HOME }).problems[0]).toContain("couldn't read the file");
  });
});
