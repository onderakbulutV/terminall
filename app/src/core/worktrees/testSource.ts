// A throwaway source repository for the worktree tests. Synthetic content only.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { realTempDir } from "../git/testRepo";

/** Runs git in `cwd` and returns its trimmed output. Throws when git fails. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** A repository in a folder whose name has a space, with two commits, on branch main, and uncommitted work: a
 *  modified file, a staged file and an untracked file. Its siblings land in the same new temp folder. */
export function makeSource(): string {
  const root = join(realTempDir(), "my project");
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test");
  git(root, "config", "commit.gpgsign", "false");
  writeFileSync(join(root, "app.py"), "a = 1\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "first");
  writeFileSync(join(root, "app.py"), "a = 2\n");
  git(root, "commit", "-q", "-am", "second");
  writeFileSync(join(root, "app.py"), "a = 3  # not committed\n");
  writeFileSync(join(root, "staged.py"), "s = 1\n");
  git(root, "add", "staged.py");
  writeFileSync(join(root, "notes.txt"), "untracked\n");
  return root;
}

/** Everything about a checkout that creating a worktree from it must leave alone. */
export function state(root: string): Record<string, string> {
  return { branch: git(root, "symbolic-ref", "--short", "HEAD"), head: git(root, "rev-parse", "HEAD"),
    status: git(root, "status", "--porcelain=v1"), app: readFileSync(join(root, "app.py"), "utf8"),
    staged: git(root, "diff", "--cached", "--name-only"), notes: readFileSync(join(root, "notes.txt"), "utf8") };
}

export function refs(root: string): string {
  return git(root, "for-each-ref", "--format=%(refname) %(objectname)");
}
