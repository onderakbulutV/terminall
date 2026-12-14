import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { spawnGit, type Runner } from "../worktrees/run";
import { GitActions, gitProblem, isBranchName } from "./actions";
import { cleanRepo, g, realTempDir } from "./testRepo";

/** Real git as a fixed author, with no signing (tests never use the user's own settings for commits). */
const testGit: Runner = (args, cwd, timeout, write) =>
  spawnGit(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], cwd, timeout, write);
const actions = new GitActions(testGit);
const status = (root: string) => g(root, "status", "--porcelain=v1").split("\n").filter(Boolean);

/** A clean repository with a bare remote it has pushed main to. */
function withRemote(): { root: string; remote: string } {
  const root = cleanRepo();
  const remote = join(realTempDir(), "remote.git");
  g(realTempDir(), "init", "-q", "--bare", "-b", "main", remote);
  g(root, "remote", "add", "origin", remote);
  g(root, "push", "-q", "-u", "origin", "main");
  return { root, remote };
}

describe("what the Git panel does to a repository", () => {
  it("knows a branch name from anything else", () => {
    for (const ok of ["feature/login", "fix-1.2", "release_3"]) expect(isBranchName(ok)).toBe(true);
    for (const bad of ["-x", "a..b", "a b", "a//b", "a.lock", "a/", "/a", "a@{1}", "x;rm"]) expect(isBranchName(bad)).toBe(false);
  });

  it("stages and unstages files, and commits what is staged", async () => {
    const root = cleanRepo();
    writeFileSync(join(root, "a.py"), "a = 2\n");
    writeFileSync(join(root, "c.py"), "c\n");
    await actions.stage(root, ["a.py"]);
    expect(status(root)).toEqual(["M  a.py", "?? c.py"]);
    await actions.unstage(root, ["a.py"]);
    expect(status(root)).toEqual([" M a.py", "?? c.py"]);
    await actions.stage(root, ["a.py"]);
    const hash = await actions.commit(root, "Change a\n\nBecause.\n");
    expect(hash).toMatch(/^[0-9a-f]{7,}$/);
    expect(g(root, "log", "-1", "--format=%B").trim()).toBe("Change a\n\nBecause.");
    expect(status(root)).toEqual(["?? c.py"]);
  });

  it("commits everything when asked, and refuses an empty message or nothing to commit", async () => {
    const root = cleanRepo();
    await expect(actions.commit(root, " \n ")).rejects.toThrow("Write a commit message");
    await expect(actions.commit(root, "Nothing")).rejects.toThrow("nothing staged");
    writeFileSync(join(root, "new.py"), "x\n");
    await actions.commit(root, "Add new", true);
    expect(status(root)).toEqual([]);
  });

  it("refuses a path outside the repository", async () => {
    const root = cleanRepo();
    await expect(actions.stage(root, ["../x"])).rejects.toThrow("No files");
    await expect(actions.stage(root, ["/etc/hosts"])).rejects.toThrow("No files");
  });

  it("creates a branch, switches between branches and lists them", async () => {
    const { root } = withRemote();
    await actions.create(root, "feature/x");
    expect((await actions.branches(root)).current).toBe("feature/x");
    await expect(actions.create(root, "feature/x")).rejects.toThrow("already exists");
    await actions.switchTo(root, "main");
    const list = await actions.branches(root);
    expect(list.current).toBe("main");
    expect(list.local).toEqual(["main", "feature/x"]);
    expect(list.base).toBe("main");
    await expect(actions.create(root, "bad name")).rejects.toThrow("isn't a branch name");
  });

  it("pushes a new branch with its upstream, and pulls what another clone pushed", async () => {
    const { root, remote } = withRemote();
    await actions.create(root, "topic");
    writeFileSync(join(root, "t.py"), "t\n");
    await actions.commit(root, "Topic", true);
    await actions.push(root);
    expect(g(root, "rev-parse", "--abbrev-ref", "topic@{u}").trim()).toBe("origin/topic");

    const other = join(realTempDir(), "other");
    g(realTempDir(), "clone", "-q", remote, other);
    writeFileSync(join(other, "b.py"), "b = 2\n");
    g(other, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qam", "Change b");
    g(other, "push", "-q", "origin", "main");

    await actions.switchTo(root, "main");
    await actions.fetch(root);
    await actions.pull(root);
    expect(g(root, "log", "-1", "--format=%s").trim()).toBe("Change b");
    expect((await actions.branches(root)).remote).toEqual([]);
  });

  it("syncs: pulls what origin has, then pushes what it doesn't; and pushes a branch that isn't checked out", async () => {
    const { root, remote } = withRemote();
    const other = join(realTempDir(), "other");
    g(realTempDir(), "clone", "-q", remote, other);
    writeFileSync(join(other, "b.py"), "b = 4\n");
    g(other, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qam", "Theirs");
    g(other, "push", "-q", "origin", "main");
    writeFileSync(join(root, "c.py"), "c\n");
    await actions.commit(root, "Ours", true);
    await actions.fetch(root);
    await expect(actions.sync(root)).rejects.toThrow("both moved on");    // diverged: never a merge it didn't ask for
    g(root, "reset", "-q", "--hard", "origin/main");
    writeFileSync(join(root, "d.py"), "d\n");
    await actions.commit(root, "Ours again", true);
    await actions.sync(root);
    expect(g(remote, "log", "-1", "--format=%s", "main").trim()).toBe("Ours again");
    g(root, "branch", "side");
    await actions.pushBranch(root, "side");
    expect(g(remote, "branch", "--list", "side").trim()).toBe("side");
  });

  it("says a push was rejected in plain words", async () => {
    const { root, remote } = withRemote();
    const other = join(realTempDir(), "other");
    g(realTempDir(), "clone", "-q", remote, other);
    writeFileSync(join(other, "b.py"), "b = 3\n");
    g(other, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qam", "Theirs");
    g(other, "push", "-q", "origin", "main");
    writeFileSync(join(root, "a.py"), "a = 3\n");
    await actions.commit(root, "Ours", true);
    await expect(actions.push(root)).rejects.toThrow("Pull first");
  });

  it("words git's failures plainly", () => {
    expect(gitProblem({ err: "fatal: could not read Username for 'https://github.com': terminal prompts disabled", out: "" }, "push"))
      .toMatch(/couldn't sign in to the remote while it tried to push/);
    expect(gitProblem({ err: "fatal: Not possible to fast-forward, aborting.", out: "" }, "pull")).toMatch(/both moved on/);
    expect(gitProblem({ err: "error: Your local changes to the following files would be overwritten by checkout", out: "" }, "switch"))
      .toMatch(/Commit or stash/);
    expect(gitProblem({ err: "fatal: something odd\nhint: try this", out: "" }, "fetch")).toBe("Couldn't fetch: something odd");
  });
});
