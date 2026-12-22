import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepo, g, realTempDir } from "../git/testRepo";
import { spawnGit, type Runner } from "../worktrees/run";
import { pieceTrees } from "./pieceTrees";

function setup() {
  const root = cleanRepo();
  const dir = join(realTempDir(), "agent-pieces");
  return { root, dir, trees: pieceTrees(dir, "/home/test"), head: g(root, "rev-parse", "HEAD").trim() };
}

describe("where steps that run side by side start", () => {
  it("is the project's last commit, on the agent's branch", async () => {
    const { root, trees, head } = setup();
    expect(await trees.start(root, "")).toEqual({ base: head, into: "main", problem: "" });
    expect(await trees.start(root, "main")).toEqual({ base: head, into: "main", problem: "" });
    expect((await trees.start(root, "feature/x")).problem).toContain("isn't on the branch feature/x yet");
  });

  it("is nowhere while the project has uncommitted work or no commit", async () => {
    const { root, trees } = setup();
    writeFileSync(join(root, "new.py"), "n = 1\n");
    expect((await trees.start(root, "main")).problem).toContain("uncommitted changes");
    const old: Runner = async (args, cwd, timeout, write) => (args[0] === "merge-tree" ? { code: 129, out: "", err: "usage" }
      : spawnGit(args, cwd, timeout, write));
    const clean = setup();
    expect((await pieceTrees(clean.dir, "/home/test", old).start(clean.root, "main")).problem).toContain("git 2.38 or newer");
    const detached = setup();
    g(detached.root, "switch", "-q", "--detach");
    expect((await detached.trees.start(detached.root, "")).problem).toContain("isn't on a branch");
    const empty = realTempDir();
    g(empty, "init", "-q");
    expect((await trees.start(empty, "")).problem).toContain("no commit");
  });
});

describe("the worktree of a step that runs beside another", () => {
  it("is on a branch of its own, with the project's ignored .env files", async () => {
    const { root, dir, trees, head } = setup();
    writeFileSync(join(root, ".gitignore"), ".env*\n");
    g(root, "add", "-A");
    g(root, "commit", "-q", "-m", "Ignore the settings.");
    writeFileSync(join(root, ".env"), "MODE=test\n");
    const { base } = await trees.start(root, "");
    expect(base).not.toBe(head);
    const tree = await trees.make(root, base, "agent-1-r2-api");
    expect(tree).toEqual({ path: join(dir, "agent-1-r2-api"), branch: "terminall/agent-1-r2-api", base });
    expect(g(tree.path, "branch", "--show-current").trim()).toBe(tree.branch);
    expect(readFileSync(join(tree.path, ".env"), "utf8")).toBe("MODE=test\n");
    expect(g(tree.path, "status", "--porcelain")).toBe("");
    expect(g(root, "branch", "--show-current").trim()).toBe("main");             // the project stays where it was
  });

  it("never takes the name, folder or branch of an earlier one", async () => {
    const { root, trees, head } = setup();
    const first = await trees.make(root, head, "agent-1-r1-api");
    const second = await trees.make(root, head, "agent-1-r1-api");
    expect([first.branch, second.branch]).toEqual(["terminall/agent-1-r1-api", "terminall/agent-1-r1-api-2"]);
    g(root, "branch", "terminall/agent-1-r1-ui");
    expect((await trees.make(root, head, "agent-1-r1-ui")).branch).toBe("terminall/agent-1-r1-ui-2");
    await expect(trees.make(root, head, "../x")).rejects.toThrow("isn't a folder name");
  });

  it("goes away only when nothing was changed or committed in it", async () => {
    const { root, trees, head } = setup();
    const same = await trees.make(root, head, "same");
    expect(await trees.dropUnchanged(root, same)).toBe(true);
    expect([existsSync(same.path), g(root, "branch", "--list", same.branch)]).toEqual([false, ""]);

    const untracked = await trees.make(root, head, "untracked");
    writeFileSync(join(untracked.path, "new.py"), "n = 1\n");
    const committed = await trees.make(root, head, "committed");
    g(committed.path, "commit", "-q", "--allow-empty", "-m", "Work.");
    const moved = await trees.make(root, head, "moved");
    g(moved.path, "switch", "-q", "-c", "elsewhere");
    for (const tree of [untracked, committed, moved]) {
      expect(await trees.dropUnchanged(root, tree)).toBe(false);
      expect(existsSync(tree.path)).toBe(true);
      expect(g(root, "branch", "--list", tree.branch)).not.toBe("");
    }
  });
});
