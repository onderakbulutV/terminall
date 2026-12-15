import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] }, ipcMain: { handle: () => {} } }));
const { cleanWorkspaces, WorkspaceStore } = await import("./workspaces");

describe("workspaces file", () => {
  it("keeps only workspaces with an id, a name and absolute folders", () => {
    expect(cleanWorkspaces([
      { id: "a", name: " API ", folders: ["/code/api/", "relative", "/code/api"] },
      { id: "a", name: "Again", folders: ["/x"] },
      { id: "bad id!", name: "B", folders: ["/b"] },
      { id: "c", name: "", folders: ["/c"] },
      { id: "d", name: "D", folders: [] },
      "nonsense",
    ])).toEqual([{ id: "a", name: "API", folders: ["/code/api"] }]);
    expect(cleanWorkspaces(null)).toEqual([]);
  });

  it("keeps a workspace's worktrees with absolute paths and a branch, each once", () => {
    const keys = { path: "/code/api-keys/", branch: "keys", source: "/code/api" };
    expect(cleanWorkspaces([{ id: "a", name: "API", folders: ["/code/api"], worktrees: [
      keys, { ...keys, branch: "again" }, { path: "relative", branch: "b", source: "/code/api" },
      { path: "/code/api-x", branch: "", source: "/code/api" }, { path: "/code/api-y", branch: "y\nz", source: "/code/api" },
      { path: "/code/api", branch: "self", source: "/code/api" }, "nonsense",
    ] }])).toEqual([{ id: "a", name: "API", folders: ["/code/api"], worktrees: [{ path: "/code/api-keys", branch: "keys", source: "/code/api" }] }]);
  });

  it("saves and loads the list, and says when the file can't be read", () => {
    const path = join(mkdtempSync(join(tmpdir(), "terminall-ws-")), "not-yet", "workspaces.json");   // its folder is made
    const store = new WorkspaceStore(path);
    expect(store.load()).toEqual({ workspaces: [], problem: "" });
    store.save([{ id: "w1", name: "Work", folders: ["/code"] }]);
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(1);
    expect(store.load().workspaces).toEqual([{ id: "w1", name: "Work", folders: ["/code"] }]);
    writeFileSync(path, "{ broken");
    expect(store.load().problem).toContain("couldn't be read");
  });
});
