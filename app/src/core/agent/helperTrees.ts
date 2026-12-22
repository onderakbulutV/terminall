// The copies a read-only helper works in: a detached worktree at a commit of the agent's project, in terminALL's own
// folder (never inside a project), removed when the helper ends. A copy holds only what is committed: no uncommitted
// work, no installed packages and no ignored files such as .env.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { HELPER_LOCK } from "../worktrees/queries";
import { spawnGit, type Runner } from "../worktrees/run";

const LOCAL = 60;

export interface HelperTrees {
  /** A new copy of `root` at `ref` (a branch or commit) named `name`; its folder. */
  make(root: string, ref: string, name: string): Promise<string>;
  /** Whether anything in the copy differs from the commit it was made at (a helper that changed files or committed). */
  changed(path: string): Promise<boolean>;
  /** Removes a copy and git's record of it. */
  remove(root: string, path: string): Promise<void>;
  /** Removes every copy left from an earlier run of terminALL. */
  sweep(roots: readonly string[]): Promise<void>;
}

const SAFE = /^[A-Za-z0-9._-]+$/;

export function helperTrees(dir: string, run: Runner = spawnGit): HelperTrees {
  const git = async (cwd: string, args: string[]) => {
    const ran = await run(args, cwd, LOCAL, true);
    if (ran.code !== 0) throw new Error(ran.err.split("\n").find((l) => l.trim())?.replace(/^(fatal|error):\s*/i, "") || "git failed.");
    return ran.out;
  };
  const made = new Map<string, string>();                    // copy -> the commit it was made at
  return {
    async make(root, ref, name) {
      if (!SAFE.test(name)) throw new Error("That isn't a folder name.");
      mkdirSync(dir, { recursive: true });
      const path = join(dir, name);
      const sha = (await git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).trim();
      // a copy an earlier run left under this name gives it up (locked copies aren't pruned)
      await git(root, ["worktree", "remove", "--force", "--force", path]).catch(() => undefined);
      await git(root, ["worktree", "prune"]).catch(() => undefined);
      // locked with terminALL's own reason: git won't prune it while it works, and the lists leave it out
      await git(root, ["worktree", "add", "--detach", "--lock", "--reason", HELPER_LOCK, "--quiet", path, sha]);
      made.set(path, sha);
      return path;
    },
    async changed(path) {
      const head = (await git(path, ["rev-parse", "HEAD"])).trim();
      if (made.has(path) && head !== made.get(path)) return true;
      return (await git(path, ["status", "--porcelain", "--untracked-files=all"])).trim() !== "";
    },
    async remove(root, path) {
      made.delete(path);
      await git(root, ["worktree", "remove", "--force", "--force", path]).catch(() => undefined);
      rmSync(path, { recursive: true, force: true });
      await git(root, ["worktree", "prune"]).catch(() => undefined);
    },
    async sweep(roots) {
      let names: string[] = [];
      try {
        names = readdirSync(dir);
      } catch {
        return;
      }
      for (const name of names) {
        for (const root of roots) await git(root, ["worktree", "remove", "--force", "--force", join(dir, name)]).catch(() => undefined);
        rmSync(join(dir, name), { recursive: true, force: true });
      }
      for (const root of roots) await git(root, ["worktree", "prune"]).catch(() => undefined);
    },
  };
}
