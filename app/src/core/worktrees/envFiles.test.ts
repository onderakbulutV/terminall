import { chmodSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyEnvFiles, envFiles } from "./envFiles";
import { spawnGit } from "./run";
import { git, makeSource } from "./testSource";

function sourceWithEnv(ignoreCommitted: boolean): string {
  const root = makeSource();
  writeFileSync(join(root, ".gitignore"), ".env\n.env.*\n!.env.example\n.env.link\n");
  if (ignoreCommitted) {
    git(root, "add", ".gitignore");
    git(root, "commit", "-q", "-m", "ignore env files");
  }
  writeFileSync(join(root, ".env"), "API_KEY=made-up\n");
  chmodSync(join(root, ".env"), 0o600);
  writeFileSync(join(root, ".env.local"), "LOCAL=1\n");
  writeFileSync(join(root, ".env.example"), "API_KEY=\n");
  git(root, "add", ".env.example");
  git(root, "commit", "-q", "-m", "example env");
  symlinkSync(join(root, ".env"), join(root, ".env.link"));
  return root;
}

const worktreeOf = (root: string): string => {
  const dest = `${root}-copy`;
  git(root, "worktree", "add", "-q", "-b", "copy", dest, "HEAD");
  return dest;
};

describe("env files for a new worktree", () => {
  it("offers only the ignored plain files at the top of the checkout", async () => {
    expect(await envFiles(sourceWithEnv(true), spawnGit)).toEqual([".env", ".env.local"]);
  });

  it("copies them with their mode, and git still shows nothing new in the worktree", async () => {
    const root = sourceWithEnv(true);
    const dest = worktreeOf(root);
    const copied = await copyEnvFiles(root, dest, await envFiles(root, spawnGit), spawnGit);
    expect(copied).toEqual([".env", ".env.local"]);
    expect(readFileSync(join(dest, ".env"), "utf8")).toBe("API_KEY=made-up\n");
    expect(statSync(join(dest, ".env")).mode & 0o777).toBe(0o600);
    expect(git(dest, "status", "--porcelain")).toBe("");
    git(dest, "add", "-A");
    expect(git(dest, "diff", "--cached", "--name-only")).toBe("");
  });

  it("copies nothing the new worktree's own ignore rules don't ignore", async () => {
    const root = sourceWithEnv(false);
    const dest = worktreeOf(root);
    expect(await copyEnvFiles(root, dest, [".env", ".env.local", ".env.example"], spawnGit)).toEqual([]);
  });

  it("never writes over a file already there, and takes no other names", async () => {
    const root = sourceWithEnv(true);
    const dest = worktreeOf(root);
    writeFileSync(join(dest, ".env"), "MINE=1\n");
    expect(await copyEnvFiles(root, dest, [".env", ".env.local", "../secret", "app.py"], spawnGit)).toEqual([".env.local"]);
    expect(readFileSync(join(dest, ".env"), "utf8")).toBe("MINE=1\n");
  });
});
