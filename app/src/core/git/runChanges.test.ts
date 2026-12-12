import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readGit, type Git } from "./run";
import { runChanges, type RunChanges } from "./runChanges";
import { snapshot, type Snapshot } from "./snapshot";
import { cleanRepo, g, realTempDir } from "./testRepo";

const write = (root: string, name: string, text: string) => writeFileSync(join(root, name), text);

/** git, except that one subcommand always fails. */
const failing = (subcommand: string): Git => (root, args, stdin) =>
  args[0] === subcommand ? { ok: false, out: "" } : readGit(root, args, stdin);

function changed(start: Snapshot, root: string, git: Git = readGit): RunChanges {
  return runChanges(start, snapshot(root, git)!, git);
}

function files(out: RunChanges): Record<string, [string, boolean, boolean]> {
  return Object.fromEntries(out.files.map((f) => [f.path, [f.status, f.committed, f.uncommitted]]));
}

describe("what one background run changed", () => {
  it("lists only what changed after a clean start", () => {
    const root = cleanRepo();
    const start = snapshot(root)!;
    expect(start.head).toBeTruthy();
    expect(start.branch).toBe("main");
    expect(start.dirty).toEqual({});
    expect(changed(start, root).files).toEqual([]);
    expect(changed(start, root).commits).toEqual([]);
    write(root, "a.py", "a = 2\n");
    write(root, "new.py", "x\n");
    unlinkSync(join(root, "b.py"));
    expect(files(changed(start, root))).toEqual({ "a.py": ["modified", false, true], "new.py": ["added", false, true],
      "b.py": ["deleted", false, true] });
  });

  it("leaves out edits made before the run unless they change again", () => {
    const root = cleanRepo();
    write(root, "a.py", "a = 2\n");                 // before the run
    write(root, "b.py", "b = 2\n");
    const start = snapshot(root)!;
    expect(new Set(Object.keys(start.dirty))).toEqual(new Set(["a.py", "b.py"]));
    write(root, "b.py", "b = 3\n");                 // the run edits an already modified file again
    expect(files(changed(start, root))).toEqual({ "b.py": ["modified", false, true] });
    g(root, "checkout", "--", "a.py");              // and undoes the other
    expect(files(changed(start, root))["a.py"]).toEqual(["reverted", false, true]);
  });

  it("lists new commits and uncommitted changes once each", () => {
    const root = cleanRepo();
    const start = snapshot(root)!;
    write(root, "a.py", "a = 2\n");
    g(root, "mv", "b.py", "c.py");
    g(root, "commit", "-q", "-am", "Change a and rename b");
    write(root, "a.py", "a = 3\n");                 // changed again after the commit
    write(root, "d.py", "d\n");
    const out = changed(start, root);
    expect(out.commits.map((c) => c.subject)).toEqual(["Change a and rename b"]);
    expect(out.ambiguous).toBe("");
    expect(files(out)).toEqual({ "a.py": ["modified", true, true], "c.py": ["renamed", true, false],
      "d.py": ["added", false, true] });
    expect(out.files.find((f) => f.path === "c.py")!.old).toBe("b.py");
    expect(out.files.map((f) => f.path)).toEqual(["a.py", "c.py", "d.py"]);
  });

  it("says when the branch was switched", () => {
    const root = cleanRepo();
    g(root, "checkout", "-q", "-b", "other");
    write(root, "o.py", "o\n");
    g(root, "add", "-A");
    g(root, "commit", "-q", "-m", "other work");
    g(root, "checkout", "-q", "main");
    const start = snapshot(root)!;
    g(root, "checkout", "-q", "other");
    const out = changed(start, root);
    expect(out.ambiguous).toContain("from main to other");
    expect(out.commits.map((c) => c.subject)).toEqual(["other work"]);
    expect(files(out)).toEqual({ "o.py": ["added", true, false] });
  });

  it("says when a reset or rebase moved away from the start", () => {
    const root = cleanRepo();
    write(root, "a.py", "a = 2\n");
    g(root, "commit", "-q", "-am", "second");
    const start = snapshot(root)!;
    g(root, "reset", "-q", "--hard", "HEAD~1");
    expect(changed(start, root).ambiguous).toContain("doesn't contain the one it started at");
  });

  it("lists every file of the first commit as added", () => {
    const root = join(realTempDir(), "r");
    mkdirSync(root);
    g(root, "init", "-q", "-b", "main");
    const start = snapshot(root)!;
    write(root, "a.py", "a\n");
    g(root, "add", "-A");
    g(root, "commit", "-q", "-m", "first");
    const out = changed(start, root);
    expect(out.commits.map((c) => c.subject)).toEqual(["first"]);
    expect(files(out)).toEqual({ "a.py": ["added", true, false] });
    expect(out.startHead).toBe("");
    expect(out.endHead).toHaveLength(12);
  });

  it("has no snapshot for a folder outside git", () => {
    expect(snapshot(realTempDir())).toBeNull();
  });

  it("still finds a file changed again when git can't read contents", () => {
    const root = cleanRepo();
    write(root, "b.py", "b = 2\n");                 // modified before the run
    const git = failing("hash-object");
    const start = snapshot(root, git)!;
    expect(start.partial).toBe(true);
    write(root, "b.py", "b = 22\n");                // changed again (another size)
    const out = changed(start, root, git);
    expect(out.partial).toBe(true);
    expect(files(out)).toEqual({ "b.py": ["modified", false, true] });
  });

  it("finds a file staged again though its worktree content is the same", () => {
    const root = cleanRepo();
    write(root, "a.py", "a = 2\n");
    g(root, "add", "a.py");
    write(root, "a.py", "a = 3\n");                 // staged and unstaged changes before the run
    const start = snapshot(root)!;
    write(root, "a.py", "a = 4\n");
    g(root, "add", "a.py");                         // the run stages something else...
    write(root, "a.py", "a = 3\n");                 // ...and leaves the worktree as it was
    expect(files(changed(start, root))).toEqual({ "a.py": ["modified", false, true] });
  });

  it("finds staged changes before the first commit", () => {
    const root = join(realTempDir(), "r");
    mkdirSync(root);
    g(root, "init", "-q", "-b", "main");
    write(root, "a.py", "a = 1\n");
    g(root, "add", "a.py");
    write(root, "a.py", "a = 2\n");
    const start = snapshot(root)!;
    expect(start.head).toBe("");
    expect(start.partial).toBe(false);
    write(root, "a.py", "a = 3\n");
    g(root, "add", "a.py");
    write(root, "a.py", "a = 2\n");
    expect(files(changed(start, root))).toEqual({ "a.py": ["modified", false, true] });
  });

  it("makes the snapshot partial when staged contents can't be read", () => {
    const root = cleanRepo();
    write(root, "a.py", "a = 2\n");
    expect(snapshot(root, failing("diff-index"))!.partial).toBe(true);
  });
});
