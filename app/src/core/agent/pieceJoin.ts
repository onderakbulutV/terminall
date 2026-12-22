// Puts the work of steps that ran side by side into their project, uncommitted. It is merged among git's objects first,
// so the project's folder is touched once, at the end, or not at all.
import { query } from "../worktrees/queries";
import { spawnGit, type Runner } from "../worktrees/run";
import type { PieceTree } from "./pieceTrees";
import { outsideOf } from "./stepGroup";

const LOCAL = 60;            // seconds for a git command that writes
// these commits stay on this Mac: the project gets their files, never the commits
const OWN = ["-c", "user.name=terminALL", "-c", "user.email=terminall@localhost"];

export interface Kept {
  commit: string;            // "" when nothing was changed
  outside: string[];         // files it didn't name; then nothing is committed
}

export interface Put {
  /** Why nothing was put in ("" when it was); `lasting`: trying again won't help. */
  problem: string;
  lasting: boolean;
  /** The files each piece left out conflicts in, by its id. */
  conflicts: Record<string, string[]>;
}

export interface PieceJoins {
  /** Commits a piece's work on its own branch, without the project's hooks. Throws when it can't. */
  keep(tree: PieceTree, writes: readonly string[]): Promise<Kept>;
  /** Merges the pieces in this order and puts the result in the project's folder, on branch `into`. */
  put(root: string, into: string, base: string, pieces: readonly { id: string; commit: string }[]): Promise<Put>;
  /** Removes the worktree of a piece whose work is in the project; its branch stays. */
  drop(root: string, tree: PieceTree, commit: string): Promise<boolean>;
  /** Deletes a joined piece's branch once the project's last commit holds all of its work; whether it did. */
  forget(root: string, branch: string, commit: string): Promise<boolean>;
}

export function pieceJoins(run: Runner = spawnGit): PieceJoins {
  const git = async (cwd: string, ...args: string[]): Promise<string> => {
    const ran = await run(args, cwd, LOCAL, true);
    if (ran.code !== 0) throw new Error(ran.err.split("\n").find((l) => l.trim())?.replace(/^(fatal|error):\s*/i, "") || `git ${args[0]} failed`);
    return ran.out.trim();
  };
  const branchOf = async (cwd: string): Promise<string> => (await query(run, cwd, "symbolic-ref", "--quiet", "--short", "HEAD")).out.trim();
  const status = (cwd: string): Promise<string> => git(cwd, "status", "--porcelain", "--untracked-files=all");
  const commitOf = (cwd: string, tree: string, parent: string, message: string): Promise<string> =>
    git(cwd, ...OWN, "commit-tree", tree, "-p", parent, "-m", message);

  /** Whether the project's folder already holds exactly `tree`: terminALL stopped right after putting it there. */
  async function holds(root: string, tree: string): Promise<boolean> {
    if ((await git(root, "write-tree")) !== tree || (await git(root, "ls-files", "--others", "--exclude-standard"))) return false;
    return (await run(["diff", "--quiet"], root, LOCAL, true)).code === 0;
  }

  return {
    async keep({ path, branch, base }, writes) {
      if ((await branchOf(path)) !== branch) throw new Error(`its worktree isn't on ${branch} any more`);
      const head = await git(path, "rev-parse", "HEAD");
      await git(path, "add", "--all");
      const tree = await git(path, "write-tree");
      const files = (await git(path, "diff", "--name-only", "--no-renames", "-z", base, tree)).split("\0").filter(Boolean);
      const outside = outsideOf(files, writes);
      if (outside.length || !files.length) {
        await git(path, "reset", "--quiet");
        return { commit: "", outside };
      }
      if (head !== base && (await git(path, "rev-parse", "HEAD^{tree}", "HEAD^")) === `${tree}\n${base}`) return { commit: head, outside };
      const commit = await commitOf(path, tree, base, `Work of ${branch}`);
      await git(path, "update-ref", `refs/heads/${branch}`, commit, head);
      return { commit, outside };
    },

    async put(root, into, base, pieces) {
      const conflicts: Record<string, string[]> = {};
      const cannot = (problem: string, lasting = false): Put => ({ problem, lasting, conflicts: {} });
      if ((await branchOf(root)) !== into) return cannot(`the project isn't on the branch ${into} any more`);
      const head = await git(root, "rev-parse", "HEAD");
      if ((await query(run, root, "merge-base", "--is-ancestor", base, head)).code !== 0) {
        return cannot(`${into} no longer holds the commit the steps started from`, true);
      }
      let joined = head;
      for (const { id, commit } of pieces) {
        const merged = await run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", joined, commit], root, LOCAL, true);
        const [tree, ...files] = merged.out.split("\0").filter(Boolean);
        if (merged.code === 1 && tree) conflicts[id] = files;
        else if (merged.code !== 0 || !tree) return cannot("git couldn't merge the steps' work (it takes git 2.38 or newer)");
        else joined = await commitOf(root, tree, joined, `Work of ${id}`);
      }
      const done: Put = { problem: "", lasting: false, conflicts };
      if (joined === head) return done;
      if (await status(root)) {
        return (await holds(root, await git(root, "rev-parse", `${joined}^{tree}`))) ? done : cannot("the project has uncommitted changes");
      }
      // like a checkout, git itself refuses this when it would write over a change
      const put = await run(["read-tree", "-m", "-u", head, joined], root, LOCAL, true);
      return put.code === 0 ? done : cannot("git couldn't write their files into it (check the project for a part of them)");
    },

    async drop(root, tree, commit) {
      try {
        if ((await git(tree.path, "rev-parse", "HEAD")) !== commit) return false;
        return (await run(["worktree", "remove", tree.path], root, LOCAL, true)).code === 0;   // without --force: refused if it has changes
      } catch {
        return false;
      }
    },

    async forget(root, branch, commit) {
      try {
        // merging it would change nothing: the work is all there
        const merged = await git(root, "merge-tree", "--write-tree", "HEAD", commit);
        if (merged !== (await git(root, "rev-parse", "HEAD^{tree}"))) return false;
        return (await run(["update-ref", "-d", `refs/heads/${branch}`, commit], root, LOCAL, true)).code === 0;
      } catch {
        return false;
      }
    },
  };
}
