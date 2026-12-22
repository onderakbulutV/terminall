// The worktrees that steps running side by side work in. They may hold the only copy of some work, so nothing here ever
// forces one away.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { create } from "../worktrees/create";
import { copyEnvFiles, envFiles } from "../worktrees/envFiles";
import { lexists } from "../worktrees/paths";
import { branchExists, query } from "../worktrees/queries";
import { spawnGit, type Runner } from "../worktrees/run";

const LOCAL = 60;            // seconds for a git command that writes
const NAMES = 50;            // tries at a name that isn't taken

export interface PieceTree {
  path: string;
  branch: string;
  base: string;              // the commit it was made at
}

/** Where steps start: a commit, and the branch their work goes to. */
export interface PieceStart {
  base: string;
  into: string;
  problem: string;           // why they can't ("" when they can)
  window?: boolean;          // it is a plan window that is nearly used up
}

export interface PieceTrees {
  /** The commit and branch steps can start from, or why they can't. `branch`: the agent's ("" for the one checked out). */
  start(root: string, branch: string): Promise<PieceStart>;
  /** A new worktree at `base` on a new branch, with the project's ignored .env files. Throws when it can't be made. */
  make(root: string, base: string, name: string): Promise<PieceTree>;
  /** Removes the worktree and its branch only if nothing was changed or committed in it; whether it did. */
  dropUnchanged(root: string, tree: PieceTree): Promise<boolean>;
}

const SAFE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function pieceTrees(dir: string, home: string, run: Runner = spawnGit): PieceTrees {
  return {
    async start(root, branch) {
      const cannot = (problem: string): PieceStart => ({ base: "", into: "", problem });
      const head = await query(run, root, "rev-parse", "--verify", "--quiet", "HEAD^{commit}");
      if (head.code !== 0 || !head.out.trim()) return cannot("the project has no commit to start from");
      const into = (await query(run, root, "symbolic-ref", "--quiet", "--short", "HEAD")).out.trim();
      if (branch && into !== branch) return cannot(`the project isn't on the branch ${branch} yet`);
      if (!into) return cannot("the project isn't on a branch");
      const status = await query(run, root, "status", "--porcelain", "--untracked-files=all");
      if (status.code !== 0) return cannot("git couldn't read the project");
      if ((await query(run, root, "merge-tree", "--write-tree", "HEAD", "HEAD")).code !== 0) {
        return cannot("putting their work together takes git 2.38 or newer");
      }
      if (status.out.trim()) return cannot("the project has uncommitted changes, which steps in worktrees of their own wouldn't have");
      return { base: head.out.trim(), into, problem: "" };
    },

    async make(root, base, name) {
      if (!SAFE.test(name)) throw new Error("That isn't a folder name.");
      mkdirSync(dir, { recursive: true });
      for (let n = 1; n <= NAMES; n++) {
        const own = n === 1 ? name : `${name}-${n}`;       // an earlier one with this name may still hold work
        const path = join(dir, own), branch = `terminall/${own}`;
        if (lexists(path) || (await branchExists(run, root, branch)) !== false) continue;
        const made = await create(root, base, branch, path, { home, run });
        if (made.status !== "created") throw new Error(made.detail || made.message);
        await copyEnvFiles(root, made.path, await envFiles(root, run), run);
        return { path: made.path, branch, base };
      }
      throw new Error("Every name for its worktree is taken.");
    },

    async dropUnchanged(root, tree) {
      const head = await query(run, tree.path, "rev-parse", "HEAD");
      const on = await query(run, tree.path, "symbolic-ref", "--quiet", "--short", "HEAD");
      const status = await query(run, tree.path, "status", "--porcelain", "--untracked-files=all");
      if ([head, on, status].some((r) => r.code !== 0)) return false;
      if (head.out.trim() !== tree.base || on.out.trim() !== tree.branch || status.out.trim()) return false;
      try {
        // without --force git itself refuses a worktree with changes, and the branch goes only while it is at its start
        if ((await run(["worktree", "remove", tree.path], root, LOCAL, true)).code !== 0) return false;
        return (await run(["update-ref", "-d", `refs/heads/${tree.branch}`, tree.base], root, LOCAL, true)).code === 0;
      } catch {
        return false;
      }
    },
  };
}
