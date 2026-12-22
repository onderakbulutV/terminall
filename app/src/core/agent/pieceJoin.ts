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
  /** The files each piece conflicts in, by its id: then nothing was put in. */
  conflicts: Record<string, string[]>;
  head: string;              // the project's last commit, which they were merged with
}

export interface Merged {
  /** Every file that differs from the project's newer commit now. */
  files: string[];
  /** Conflicting files without both versions in them (deleted on one side, not text): then nothing was merged. */
  plain: string[];
}

export interface PieceJoins {
  /** Commits a piece's work on its own branch, without the project's hooks; `own`: an earlier commit of its work that
   *  stays in the branch's history. Throws when it can't. */
  keep(tree: PieceTree, writes: readonly string[], own?: string): Promise<Kept>;
  /** Merges the pieces in this order and, when none conflicts, puts the result in the project's folder, on branch `into`. */
  put(root: string, into: string, pieces: readonly { id: string; commit: string; base: string }[]): Promise<Put>;
  /** Merges the project's newer commit into a piece's worktree, both versions left in the files that conflict, and
   *  commits that on its branch, on top of its own commit. Throws when it can't. */
  merge(tree: PieceTree, commit: string, onto: string, conflicts: readonly string[]): Promise<Merged>;
  /** The files among these that still hold both versions of a conflict in this commit. */
  unsettled(tree: PieceTree, commit: string, files: readonly string[]): Promise<string[]>;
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
  const commitOf = (cwd: string, tree: string, parents: readonly string[], message: string): Promise<string> =>
    git(cwd, ...OWN, "commit-tree", tree, ...parents.flatMap((p) => ["-p", p]), "-m", message);
  const changed = async (cwd: string, from: string, to: string): Promise<string[]> =>
    (await git(cwd, "diff", "--name-only", "--no-renames", "-z", from, to)).split("\0").filter(Boolean);

  async function marked(cwd: string, tree: string, files: readonly string[]): Promise<string[]> {
    const ran = await run(["--literal-pathspecs", "grep", "-lzE", "^(<{7}|>{7})( |$)", tree, "--", ...files], cwd, LOCAL, true);
    if (ran.code > 1) throw new Error("git couldn't read the files that conflicted");
    return ran.out.split("\0").filter(Boolean).map((f) => f.slice(tree.length + 1));       // "<tree>:<path>"
  }

  /** Whether the project's folder already holds exactly `tree`: terminALL stopped right after putting it there. */
  async function holds(root: string, tree: string): Promise<boolean> {
    if ((await git(root, "write-tree")) !== tree || (await git(root, "ls-files", "--others", "--exclude-standard"))) return false;
    return (await run(["diff", "--quiet"], root, LOCAL, true)).code === 0;
  }

  return {
    async keep({ path, branch, base }, writes, own = "") {
      const parents = own ? [base, own] : [base];
      if ((await branchOf(path)) !== branch) throw new Error(`its worktree isn't on ${branch} any more`);
      const head = await git(path, "rev-parse", "HEAD");
      await git(path, "add", "--all");
      const tree = await git(path, "write-tree");
      const files = await changed(path, base, tree);
      const outside = outsideOf(files, writes);
      if (outside.length || !files.length) {
        await git(path, "reset", "--quiet");
        return { commit: "", outside };
      }
      if (head !== base && (await git(path, "show", "-s", "--format=%T %P", "HEAD")) === [tree, ...parents].join(" ")) return { commit: head, outside };
      const commit = await commitOf(path, tree, parents, `Work of ${branch}`);
      await git(path, "update-ref", `refs/heads/${branch}`, commit, head);
      return { commit, outside };
    },

    async put(root, into, pieces) {
      const conflicts: Record<string, string[]> = {};
      const cannot = (problem: string, lasting = false): Put => ({ problem, lasting, conflicts: {}, head: "" });
      if ((await branchOf(root)) !== into) return cannot(`the project isn't on the branch ${into} any more`);
      const head = await git(root, "rev-parse", "HEAD");
      for (const { base } of pieces) {
        if ((await query(run, root, "merge-base", "--is-ancestor", base, head)).code !== 0) {
          return cannot(`${into} no longer holds the commit the steps started from`, true);
        }
      }
      let joined = head;
      for (const { id, commit } of pieces) {
        const merged = await run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", joined, commit], root, LOCAL, true);
        const [tree, ...files] = merged.out.split("\0").filter(Boolean);
        if (merged.code === 1 && tree) conflicts[id] = files;
        else if (merged.code !== 0 || !tree) return cannot("git couldn't merge the steps' work (it takes git 2.38 or newer)");
        else joined = await commitOf(root, tree, [joined], `Work of ${id}`);
      }
      const done: Put = { problem: "", lasting: false, conflicts, head };
      if (joined === head || Object.keys(conflicts).length) return done;
      if (await status(root)) {
        return (await holds(root, await git(root, "rev-parse", `${joined}^{tree}`))) ? done : cannot("the project has uncommitted changes");
      }
      // like a checkout, git itself refuses this when it would write over a change
      const put = await run(["read-tree", "-m", "-u", head, joined], root, LOCAL, true);
      return put.code === 0 ? done : cannot("git couldn't write their files into it (check the project for a part of them)");
    },

    async merge({ path, branch }, commit, onto, conflicts) {
      if ((await branchOf(path)) !== branch || (await git(path, "rev-parse", "HEAD")) !== commit || (await status(path))) {
        throw new Error("its worktree has changed since");
      }
      const merged = await run(["-c", "merge.conflictStyle=merge", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", onto, commit], path, LOCAL, true);
      const tree = merged.out.split("\0")[0];
      if (merged.code > 1 || !tree) throw new Error("git couldn't merge it");
      const both = await marked(path, tree, conflicts);
      const plain = conflicts.filter((f) => !both.includes(f));
      if (plain.length) return { files: [], plain };
      // its own commit stays in the branch's history
      const next = await commitOf(path, tree, [onto, commit], `Newer commits merged into ${branch}`);
      await git(path, "read-tree", "-m", "-u", commit, next);
      await git(path, "update-ref", `refs/heads/${branch}`, next, commit);
      return { files: await changed(path, onto, next), plain: [] };
    },

    unsettled: ({ path }, commit, files) => marked(path, commit, files),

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
