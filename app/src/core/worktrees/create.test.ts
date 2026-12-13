import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { HOME } from "../testing/fixtures";
import { create } from "./create";
import { preview } from "./preview";
import { GitTimeout, spawnGit, type Runner } from "./run";
import { git, makeSource, refs, state } from "./testSource";

let source: string, parent: string;

beforeEach(() => {
  source = makeSource();
  parent = dirname(source);
});

/** The previewed source and base commit (the form's values). */
async function pinned(run?: Runner): Promise<{ source: string; base: string; short: string }> {
  const p = await preview(source, { home: HOME, run });
  if (!p.ok) throw new Error(p.error);
  return p;
}

const isAdd = (args: string[]) => args[0] === "worktree" && args[1] === "add";

describe("create", () => {
  it("makes the branch and checkout at the previewed commit and leaves the source alone", async () => {
    const p = await pinned();
    const before = state(source);
    const dest = join(parent, "my project feature");
    const r = await create(p.source, p.base, "feature/one", dest, { home: HOME });
    expect(r.status).toBe("created");
    expect(r).toMatchObject({ retry: false, path: dest, branch: "feature/one", base: p.base });
    expect(git(dest, "rev-parse", "HEAD")).toBe(p.base);
    expect(git(dest, "symbolic-ref", "--short", "HEAD")).toBe("feature/one");
    expect(git(source, "rev-parse", "refs/heads/feature/one")).toBe(p.base);
    expect(readFileSync(join(dest, "app.py"), "utf8")).toBe("a = 2\n");
    expect(git(dest, "status", "--porcelain=v1")).toBe("");
    expect(state(source)).toEqual(before);
  });

  it("starts at the pinned commit even after new commits", async () => {
    const p = await pinned();
    git(source, "commit", "-q", "--allow-empty", "-m", "third");
    const r = await create(p.source, p.base, "pinned", join(parent, "pinned"), { home: HOME });
    expect(r.status).toBe("created");
    expect(git(join(parent, "pinned"), "rev-parse", "HEAD")).toBe(p.base);
    expect(git(source, "rev-parse", "HEAD")).not.toBe(p.base);
  });

  it("rejects what validation rejects without touching git", async () => {
    const p = await pinned();
    git(source, "branch", "taken");
    const before = refs(source);
    const r = await create(p.source, p.base, "taken", join(parent, "d"), { home: HOME });
    expect(r).toMatchObject({ status: "rejected", retry: true });
    expect(r.errors?.branch).toBeTruthy();
    expect(refs(source)).toBe(before);
    expect(existsSync(join(parent, "d"))).toBe(false);
  });

  it("rejects a bad or unknown base", async () => {
    const p = await pinned();
    for (const base of ["", "HEAD", p.short, "0".repeat(40)]) {
      expect((await create(p.source, base, "b", join(parent, "d"), { home: HOME })).status).toBe("rejected");
    }
    expect(existsSync(join(parent, "d"))).toBe(false);
    expect(refs(source)).not.toContain("refs/heads/b ");
  });

  it("rejects a second request for the same destination", async () => {
    const p = await pinned();
    const dest = join(parent, "same");
    expect((await create(p.source, p.base, "one", dest, { home: HOME })).status).toBe("created");
    const r = await create(p.source, p.base, "two", dest, { home: HOME });
    expect(r.status).toBe("rejected");
    expect(r.errors?.destination).toContain("already exists");
    expect(refs(source)).not.toContain("refs/heads/two ");
    expect(git(dest, "symbolic-ref", "--short", "HEAD")).toBe("one");
  });

  it("rejects a destination Git refuses after validation, and keeps the other folder", async () => {
    // Two requests race past validation: Git's own check refuses the second.
    const p = await pinned();
    const dest = join(parent, "raced");
    const otherRequestWins: Runner = async (args, cwd, timeout, write) => {
      if (isAdd(args)) await spawnGit(["worktree", "add", "-b", "winner", dest, p.base], cwd, timeout, true);
      return spawnGit(args, cwd, timeout, write);
    };
    const r = await create(p.source, p.base, "loser", dest, { home: HOME, run: otherRequestWins });
    expect(r).toMatchObject({ status: "rejected", retry: true });
    expect(r.detail).toContain("already exists");
    expect(git(dest, "symbolic-ref", "--short", "HEAD")).toBe("winner");
    // Git keeps the branch it made before refusing the folder; it is reported, not deleted.
    expect(r.leftBranch).toBe(true);
    expect(r.message).toContain("git branch -D loser");
    expect(git(source, "rev-parse", "refs/heads/loser")).toBe(p.base);
  });

  it("says uncertain and keeps everything when git times out after making the checkout", async () => {
    const p = await pinned();
    const dest = join(parent, "slow");
    const finishesThenTimesOut: Runner = async (args, cwd, timeout, write) => {
      const out = await spawnGit(args, cwd, timeout, write);
      if (isAdd(args)) throw new GitTimeout(timeout);
      return out;
    };
    const r = await create(p.source, p.base, "slow", dest, { home: HOME, run: finishesThenTimesOut }, 5);
    expect(r).toMatchObject({ status: "uncertain", retry: false });
    expect(r.found).toMatchObject({ listed: true, branch: true, head: p.base });
    expect(r.message).toContain("didn't finish within 5 seconds");
    expect(r.message).toContain("Nothing was removed");
    expect(existsSync(join(dest, "app.py"))).toBe(true);
  });

  it("says uncertain and leaves the partial checkout when git is cut off while it writes files", async () => {
    git(source, "config", "filter.slow.smudge", "sleep 30; cat");
    git(source, "config", "filter.slow.clean", "cat");
    writeFileSync(join(source, ".gitattributes"), "*.txt filter=slow\n");
    writeFileSync(join(source, "big.txt"), "data\n");
    git(source, "add", ".gitattributes", "big.txt");
    git(source, "commit", "-q", "-m", "slow file");
    const p = await pinned();
    const dest = join(parent, "partial");
    const started = Date.now();
    const r = await create(p.source, p.base, "partial", dest, { home: HOME }, 1);
    expect(Date.now() - started).toBeLessThan(10_000);       // the filter's sleep was killed with git
    expect(r.status).toBe("uncertain");
    expect(r.retry).toBe(false);
    expect(r.found).toMatchObject({ branch: true, exists: true, listed: true, locked: true });
    expect(existsSync(dest)).toBe(true);
    expect(git(source, "rev-parse", "refs/heads/partial")).toBe(p.base);
    expect(r.message).toContain("git worktree list");
  }, 20_000);

  it("can be retried when git timed out before making anything", async () => {
    const p = await pinned();
    const neverStarts: Runner = async (args, cwd, timeout, write) => {
      if (isAdd(args)) throw new GitTimeout(timeout);
      return spawnGit(args, cwd, timeout, write);
    };
    const r = await create(p.source, p.base, "later", join(parent, "later"), { home: HOME, run: neverStarts });
    expect(r).toMatchObject({ status: "rejected", retry: true, leftBranch: false });
    expect(r.message).toContain("try again");
  });

  it("rejects when git can't start", async () => {
    const p = await pinned();
    const cannotStart: Runner = async (args, cwd, timeout, write) => {
      if (isAdd(args)) throw new Error("git isn't installed, or isn't on your PATH.");
      return spawnGit(args, cwd, timeout, write);
    };
    const r = await create(p.source, p.base, "x", join(parent, "x"), { home: HOME, run: cannotStart });
    expect(r).toMatchObject({ status: "rejected", retry: true, message: "Couldn't run git.", detail: "git isn't installed, or isn't on your PATH." });
  });

  it("says uncertain when git reports success that doesn't match the disk", async () => {
    const p = await pinned();
    const claimsSuccess: Runner = async (args, cwd, timeout, write) =>
      isAdd(args) ? { code: 0, out: "", err: "" } : spawnGit(args, cwd, timeout, write);
    const r = await create(p.source, p.base, "ghost", join(parent, "ghost"), { home: HOME, run: claimsSuccess });
    expect(r.status).toBe("uncertain");
    expect(r.found?.listed).toBe(false);
    expect(r.message).toContain("isn't where it should be");
  });
});

describe("spawnGit", () => {
  it("stops git and its children at the time limit", async () => {
    const marker = join(parent, "still running");
    const script = `sleep 1; touch '${marker}'`;
    await expect(spawnGit(["-c", `alias.wait=!${script}`, "wait"], parent, 0.3)).rejects.toBeInstanceOf(GitTimeout);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(existsSync(marker)).toBe(false);
  }, 10_000);

  it("returns the exit code and both outputs", async () => {
    const r = await spawnGit(["rev-parse", "--verify", "--quiet", "nope"], source, 10);
    expect(r.code).toBe(1);
    expect((await spawnGit(["rev-parse", "--show-toplevel"], source, 10)).out.trim()).toBe(source);
    expect((await spawnGit(["no-such-command"], source, 10)).err).toContain("no-such-command");
  });
});
