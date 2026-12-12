import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { realTempDir } from "../git/testRepo";
import { HOME } from "../testing/fixtures";
import { git, makeSource } from "./testSource";
import { validate } from "./validate";

const deps = { home: HOME };
let source: string, parent: string;

beforeEach(() => {
  source = makeSource();
  parent = dirname(source);
});

const destinationError = async (dest: string) => (await validate(source, "new", dest, deps)).errors.destination;

describe("validate", () => {
  it("accepts a fresh branch and a new sibling folder", async () => {
    expect(await validate(source, "feature/x", join(parent, "new checkout"), deps))
      .toEqual({ ok: true, errors: {}, destination: join(parent, "new checkout") });
  });

  it("expands ~ and folds . and .. in the destination", async () => {
    const v = await validate(source, "x", "~/sub/../new checkout/", { home: parent });
    expect(v).toEqual({ ok: true, errors: {}, destination: join(parent, "new checkout") });
  });

  it.each(["", "has space", "-x", "ends.lock", "a..b", "HEAD", "@{-1}", "x~1", "x:y"])("refuses the branch name %j", async (name) => {
    const v = await validate(source, name, join(parent, "dest"), deps);
    expect(v.ok).toBe(false);
    expect(v.errors.branch).toBeTruthy();
    expect(v.errors.destination).toBeUndefined();
  });

  it("refuses an existing branch", async () => {
    git(source, "branch", "taken");
    expect((await validate(source, "taken", join(parent, "dest"), deps)).errors.branch).toContain("already exists");
  });

  it("refuses an existing destination", async () => {
    mkdirSync(join(parent, "here"));
    writeFileSync(join(parent, "a file"), "x");
    for (const name of ["here", "a file"]) expect(await destinationError(join(parent, name))).toContain("already exists");
  });

  it("refuses a destination whose parent is missing, or that is relative or empty", async () => {
    expect(await destinationError(join(parent, "no", "dest"))).toContain("doesn't exist");
    expect(await destinationError("relative/dest")).toContain("full path");
    expect(await destinationError("")).toBeTruthy();
  });

  it("refuses a destination inside the source checkout, even through a symlink", async () => {
    expect(await destinationError(join(source, "nested"))).toContain("inside the checkout you're starting from");
    symlinkSync(source, join(parent, "link"));
    expect(await destinationError(join(parent, "link", "nested"))).toContain("inside the checkout you're starting from");
  });

  it("refuses a destination inside another worktree or another repository", async () => {
    const otherWorktree = join(parent, "second");
    git(source, "worktree", "add", "-q", "-b", "second", otherWorktree);
    expect(await destinationError(join(otherWorktree, "deeper"))).toContain("another checkout of this repository");
    const otherRepo = join(realTempDir(), "other repo");
    mkdirSync(otherRepo);
    git(otherRepo, "init", "-q");
    expect(await destinationError(join(otherRepo, "inside"))).toContain("another Git checkout");
  });

  it("refuses a path Git still has registered", async () => {
    const gone = join(parent, "gone");
    git(source, "worktree", "add", "-q", "-b", "gone", gone);
    rmSync(gone, { recursive: true, force: true });
    expect(await destinationError(gone)).toContain("registered");
  });

  it("refuses a source that isn't a checkout root", async () => {
    mkdirSync(join(source, "pkg"));
    const elsewhere = realTempDir();
    expect((await validate(join(source, "pkg"), "new", join(elsewhere, "d"), deps)).errors.source).toBeTruthy();
    expect((await validate(join(elsewhere, "nowhere"), "new", join(elsewhere, "d"), deps)).errors.source).toBeTruthy();
  });
});
