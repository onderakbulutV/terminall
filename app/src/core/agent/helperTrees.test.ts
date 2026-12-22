import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepo, g, realTempDir } from "../git/testRepo";
import { helperTrees } from "./helperTrees";
import { worktreeList } from "../worktrees/queries";
import { spawnGit } from "../worktrees/run";

describe("a read-only helper's copy", () => {
  it("is a detached copy of the commit, outside the project, that tells whether it was changed and goes away", async () => {
    const root = cleanRepo();
    writeFileSync(join(root, "a.py"), "a = 2\n");                 // uncommitted work stays out of the copy
    const dir = join(realTempDir(), "agent-helpers");
    const trees = helperTrees(dir);
    const path = await trees.make(root, "HEAD", "a1-r1-1");
    expect(path).toBe(join(dir, "a1-r1-1"));
    expect(g(path, "status", "--porcelain")).toBe("");
    expect(g(path, "branch", "--show-current").trim()).toBe("");   // detached: no branch is moved by it
    expect(await trees.changed(path)).toBe(false);
    expect((await worktreeList(spawnGit, root))!.map((w) => w.path)).toEqual([root]);   // terminALL's own: not listed
    g(path, "commit", "-q", "--allow-empty", "-m", "Committed in the copy.");
    expect(await trees.changed(path)).toBe(true);                   // a commit counts, with nothing left to see
    g(path, "reset", "-q", "--hard", "HEAD~1");
    writeFileSync(join(path, "b.py"), "b = 9\n");
    expect(await trees.changed(path)).toBe(true);
    await trees.remove(root, path);
    expect(existsSync(path)).toBe(false);
    expect(g(root, "worktree", "list")).not.toContain("a1-r1-1");
  });

  it("makes a copy again under a name whose folder an earlier run left registered and gone", async () => {
    const root = cleanRepo();
    const dir = join(realTempDir(), "agent-helpers");
    const trees = helperTrees(dir);
    const path = await trees.make(root, "HEAD", "a1-r1-1");
    rmSync(path, { recursive: true, force: true });
    expect(await helperTrees(dir).make(root, "HEAD", "a1-r1-1")).toBe(path);
  });

  it("refuses an odd name, and sweeps copies an earlier run left", async () => {
    const root = cleanRepo();
    const dir = join(realTempDir(), "agent-helpers");
    const trees = helperTrees(dir);
    await expect(trees.make(root, "HEAD", "../x")).rejects.toThrow("isn't a folder name");
    await trees.make(root, "main", "left-1");
    await trees.sweep([root]);
    expect(readdirSync(dir)).toEqual([]);
    expect(g(root, "worktree", "list").trim().split("\n")).toHaveLength(1);
  });
});
