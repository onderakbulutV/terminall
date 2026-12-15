import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Workspace } from "@shared/workspaces";
import { createIn, removeCheck, removeIn, startIn } from "./inWorkspace";
import { canonical } from "./paths";
import { git, makeSource } from "./testSource";

const deps = { home: "/nowhere" };

function setup(): { root: string; ws: Workspace } {
  const root = canonical(makeSource());
  writeFileSync(join(root, ".gitignore"), ".env\n");
  git(root, "add", ".gitignore");
  git(root, "commit", "-q", "-m", "ignore env");
  writeFileSync(join(root, ".env"), "TOKEN=made-up\n");
  return { root, ws: { id: "w1", name: "Project", folders: [root] } };
}

async function made(root: string, ws: Workspace, branch: string, copyEnv = true) {
  const start = await startIn([ws], ws.id, root, deps);
  if (!start.ok) throw new Error(start.error);
  const dest = `${root}-${branch}`;
  const out = await createIn([ws], { workspace: ws.id, folder: root, source: start.preview.source, base: start.preview.base,
    branch, destination: dest, kind: "terminal", copyEnv }, deps);
  if ("error" in out) throw new Error(out.error);
  const record = { path: out.result.path, branch: out.branch, source: out.source };
  return { out, ws: { ...ws, worktrees: [...(ws.worktrees ?? []), record] }, path: out.result.path };
}

describe("a worktree made from a workspace", () => {
  it("starts only from one of the workspace's own folders, and offers its ignored .env files", async () => {
    const { root, ws } = setup();
    expect(await startIn([ws], "w1", "/somewhere/else", deps)).toEqual({ ok: false, error: "This workspace no longer has that folder." });
    const start = await startIn([ws], "w1", root, deps);
    expect(start.ok && start.envFiles).toEqual([".env"]);
  });

  it("creates the worktree, copies the .env file and says where the session opens", async () => {
    const { root, ws } = setup();
    const { out, path } = await made(root, ws, "keys");
    expect(out.result.status).toBe("created");
    expect(out.launch).toEqual({ folder: path, agent: "terminal" });
    expect(out.copied).toEqual([".env"]);
    expect(readFileSync(join(path, ".env"), "utf8")).toBe("TOKEN=made-up\n");
    expect(git(path, "status", "--porcelain")).toBe("");
  });

  it("copies nothing when asked not to", async () => {
    const { root, ws } = setup();
    const { out, path } = await made(root, ws, "plain", false);
    expect(out.copied).toEqual([]);
    expect(existsSync(join(path, ".env"))).toBe(false);
  });
});

describe("removing a worktree", () => {
  it("refuses the main checkout and worktrees terminALL didn't make", async () => {
    const { root, ws } = setup();
    const main = { ...ws, worktrees: [{ path: root, branch: "main", source: root }] };
    expect(await removeIn([main], "w1", root, deps)).toEqual({ ok: false, error: "The main checkout can't be removed." });
    expect(await removeCheck([ws], "w1", `${root}-x`, deps)).toEqual({ ok: false, error: "terminALL didn't make this worktree, so it doesn't remove it." });
  });

  it("counts what would be lost, then removes the folder and keeps an unmerged branch", async () => {
    const { root, ws: first } = setup();
    const { ws, path } = await made(root, first, "work");
    writeFileSync(join(path, "new.py"), "n = 1\n");
    git(path, "add", "new.py");
    git(path, "commit", "-q", "-m", "work");
    writeFileSync(join(path, "draft.py"), "d = 1\n");
    expect(await removeCheck([ws], "w1", path, deps)).toEqual({ ok: true, branch: "work", changes: 1, unpushed: 1, merged: false, own: 1 });
    expect(await removeIn([ws], "w1", path, deps)).toEqual({ ok: true, branchDeleted: false });
    expect(existsSync(path)).toBe(false);
    expect(git(root, "branch", "--list", "work")).toContain("work");
  });

  it("deletes the branch when main already has its changes, as a rebase merge leaves them", async () => {
    const { root, ws: first } = setup();
    const { ws, path } = await made(root, first, "done");
    writeFileSync(join(path, "done.py"), "x = 1\n");
    git(path, "add", "done.py");
    git(path, "commit", "-q", "-m", "done");
    git(root, "stash", "-q", "-u");
    git(root, "cherry-pick", git(path, "rev-parse", "HEAD"));
    expect(await removeCheck([ws], "w1", path, deps)).toMatchObject({ ok: true, merged: true });
    expect(await removeIn([ws], "w1", path, deps)).toEqual({ ok: true, branchDeleted: true });
    expect(git(root, "branch", "--list", "done")).toBe("");
  });

  it("forgets a worktree whose folder was already deleted", async () => {
    const { root, ws: first } = setup();
    const { ws, path } = await made(root, first, "gone");
    git(root, "worktree", "remove", "--force", path);
    expect(await removeIn([ws], "w1", path, deps)).toEqual({ ok: true, branchDeleted: true });
  });
});
