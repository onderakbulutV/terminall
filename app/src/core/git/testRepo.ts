// Throwaway git repositories for tests, in new temp folders. Synthetic content only.
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../testing/fixtures";

/** A new empty folder with symlinks resolved (macOS temp folders sit behind /var -> /private/var). */
export const realTempDir = (): string => realpathSync(tempDir());

/** Runs git in `root` as a fixed test author, with no signing, and returns its output. Throws when git fails. */
export function g(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.com",
    "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** A repository with one modified file (app.py), one untracked file (new.py) and an ignored name (secret.txt). */
export function dirtyRepo(): string {
  const root = realTempDir();
  g(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "app.py"), "a = 1\nb = 2\n");
  writeFileSync(join(root, ".gitignore"), "secret.txt\n");
  g(root, "add", "-A");
  g(root, "commit", "-q", "-m", "init");
  writeFileSync(join(root, "app.py"), "a = 1\nb = 3\n");
  writeFileSync(join(root, "new.py"), "x\ny\n");
  return root;
}

/** A clean repository "r" inside a new temp folder, on main, with a.py and b.py committed. */
export function cleanRepo(): string {
  const root = join(realTempDir(), "r");
  mkdirSync(root);
  g(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "a.py"), "a = 1\n");
  writeFileSync(join(root, "b.py"), "b = 1\n");
  g(root, "add", "-A");
  g(root, "commit", "-q", "-m", "init");
  return root;
}
