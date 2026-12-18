import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cleanTabLayout } from "@shared/tabLayout";

vi.mock("electron", () => ({ ipcMain: { handle: () => undefined, on: () => undefined } }));
const { TabLayoutStore } = await import("./tabLayout");

const id = "3f2a9c1e-7b4d-4e8a-9f00-1234567890ab";

describe("the tabs kept for the next start", () => {
  it("keeps known tabs only, absolute folders, ids safe to type, and places that exist", () => {
    expect(cleanTabLayout({
      tabs: [{ kind: "overview" }, { kind: "terminal", name: "api", cwd: "/code/api", agent: "claude", resume: id, workspace: "w1" },
        { kind: "terminal", name: "x", cwd: "relative", agent: "codex", resume: "x; rm -rf ~" }, { kind: "chat", chat: "c1" }, { kind: "nonsense" }],
      active: 1, side: 3, sideOpen: true,
    })).toEqual({
      tabs: [{ kind: "overview" }, { kind: "terminal", name: "api", cwd: "/code/api", agent: "claude", resume: id, workspace: "w1" },
        { kind: "terminal", name: "x", agent: "codex" }, { kind: "chat", chat: "c1" }],
      active: 1, side: 3, sideOpen: true,
    });
    expect(cleanTabLayout({ tabs: [{ kind: "overview" }], active: 7, side: 0, sideOpen: true })).toEqual({ tabs: [{ kind: "overview" }], active: null, side: 0, sideOpen: true });
    expect(cleanTabLayout("nope")).toBeNull();
    expect(cleanTabLayout({ tabs: [], active: null, side: null, sideOpen: true, sideView: "git", sideChat: "c1" }))
      .toEqual({ tabs: [], active: null, side: null, sideOpen: true, sideView: "git", sideChat: "c1" });   // the side panel's view
    expect(cleanTabLayout({ tabs: [], active: null, side: null, sideOpen: true, sideView: "files" }))
      .toEqual({ tabs: [], active: null, side: null, sideOpen: true, sideView: "files" });
    expect(cleanTabLayout({ tabs: [], active: null, side: null, sideOpen: true, sideView: "nope" }))
      .toEqual({ tabs: [], active: null, side: null, sideOpen: false });
  });

  it("ignores what the window saves while it closes, until the next page loads the layout", () => {
    const path = join(mkdtempSync(join(tmpdir(), "tabs-")), "tabs.json");
    const store = new TabLayoutStore(path);
    expect(store.load()).toBeNull();
    store.save({ tabs: [{ kind: "terminal", name: "api" }], active: 0, side: null, sideOpen: false });
    store.freeze();
    store.save({ tabs: [], active: null, side: null, sideOpen: false });         // its terminals closing as it quits
    expect(store.load()?.tabs).toEqual([{ kind: "terminal", name: "api" }]);
    store.save({ tabs: [], active: null, side: null, sideOpen: false });
    expect(store.load()?.tabs).toEqual([]);
    writeFileSync(path, "{ broken");
    expect(store.load()).toBeNull();
  });
});
