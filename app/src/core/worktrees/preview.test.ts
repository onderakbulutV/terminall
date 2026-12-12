import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { realTempDir } from "../git/testRepo";
import { HOME } from "../testing/fixtures";
import { preview, suggestDestination } from "./preview";
import { git, makeSource, refs, state } from "./testSource";

const deps = { home: HOME };
let source: string;

beforeEach(() => {
  source = makeSource();
});

describe("preview", () => {
  it("pins the HEAD commit and suggests a sibling without writing anything", async () => {
    const before = state(source), beforeRefs = refs(source);
    const p = await preview(`${source}/.`, deps);
    if (!p.ok) throw new Error(p.error);
    expect(p.source).toBe(source);
    expect(p.base).toBe(git(source, "rev-parse", "HEAD"));
    expect(p.base).toHaveLength(40);
    expect(p.short).toBe(p.base.slice(0, 7));
    expect(p.subject).toBe("second");
    expect(p.repo).toBe("my project");
    expect([p.branch, p.detached]).toEqual(["main", false]);
    expect(p.suggestedBranch).toBe("worktree-1");
    expect(p.suggestedDestination).toBe(join(dirname(p.source), "my project-worktree-1"));
    expect(existsSync(p.suggestedDestination)).toBe(false);
    expect(state(source)).toEqual(before);
    expect(refs(source)).toBe(beforeRefs);
    expect(git(source, "worktree", "list", "--porcelain").split("worktree ").length - 1).toBe(1);
  });

  it("resolves the checkout root from a subfolder", async () => {
    mkdirSync(join(source, "pkg"));
    expect(await preview(join(source, "pkg"), deps)).toMatchObject({ ok: true, source });
  });

  it("expands ~ in the folder", async () => {
    expect(await preview("~", { home: source })).toMatchObject({ ok: true, source });
  });

  it("shows a detached HEAD", async () => {
    git(source, "stash", "-q", "--include-untracked");
    const first = git(source, "rev-parse", "HEAD~1");
    git(source, "checkout", "-q", "--detach", first);
    expect(await preview(source, deps)).toMatchObject({ ok: true, detached: true, branch: null, base: first });
  });

  it("skips suggestions that are already taken", async () => {
    git(source, "branch", "worktree-1");
    mkdirSync(join(dirname(source), "my project-worktree-2"));
    const p = await preview(source, deps);
    expect(p).toMatchObject({ ok: true, suggestedBranch: "worktree-3" });
    expect(p.ok && p.suggestedDestination.endsWith("my project-worktree-3")).toBe(true);
  });

  it("refuses a folder outside git", async () => {
    const plain = join(realTempDir(), "plain folder");
    mkdirSync(plain);
    const p = await preview(plain, deps);
    expect(Object.keys(p)).toEqual(["ok", "error"]);
    expect(p.ok === false && p.error).toContain("isn't inside a Git repository");
  });

  it("refuses a missing folder", async () => {
    expect((await preview(join(realTempDir(), "gone"), deps)).ok).toBe(false);
    expect((await preview("", deps)).ok).toBe(false);
  });

  it("refuses a repository with no commits", async () => {
    const empty = join(realTempDir(), "empty");
    mkdirSync(empty);
    execFileSync("git", ["-C", empty, "init", "-q", "-b", "main"]);
    const p = await preview(empty, deps);
    expect(p.ok === false && p.error).toContain("no commits");
  });
});

describe("suggestDestination", () => {
  it("turns slashes and spaces into dashes", () => {
    expect(suggestDestination("/code/app", "fix/login bug")).toBe("/code/app-fix-login-bug");
    expect(suggestDestination("/code/app", "--")).toBe("/code/app-worktree");
  });
});
