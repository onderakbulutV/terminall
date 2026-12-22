// The git that delivering an agent's branch needs: the repository's base branch on origin, the commits the branch
// would push (each with its message, the lines it adds, its files and its links), and a push without force. The
// runner is injected: tests use real throwaway repositories, and the demo pushes nothing.
import { isBranchName } from "@shared/git";
import { gitProblem } from "../../git/actions";
import { githubSlug } from "../../git/repoInfo";
import { DEMO_HEAD } from "../../github/demo";
import { spawnGit, type Runner } from "../../worktrees/run";
import type { PushedCommit } from "./textGate";

const LOCAL = 20;
const NETWORK = 120;
/** More commits than this on one branch aren't delivered from a card. */
export const MAX_PUSHED = 100;
const MAX_ADDED_LINES = 20000;

export interface DeliveryGit {
  /** The repository's name on GitHub ("owner/name"), or null when its origin isn't there. */
  slug(root: string): Promise<string | null>;
  /** The branch origin's HEAD points at ("main"), or null when it can't tell. */
  base(root: string): Promise<string | null>;
  /** Fetches the base branch, so what the branch would push is counted against origin as it is now. */
  fetch(root: string, base: string): Promise<void>;
  /** Whether the branch exists here. */
  has(root: string, branch: string): Promise<boolean>;
  /** The commit the branch is at. */
  head(root: string, branch: string): Promise<string>;
  /** The commits up to `tip` (a commit, or a branch's name) that origin's base doesn't have, oldest first. */
  pending(root: string, tip: string, base: string): Promise<PushedCommit[]>;
  /** git's user.name and user.email in the repository. */
  names(root: string): Promise<string[]>;
  /** Pushes this commit of the branch to origin under the branch's name; never with force. */
  push(root: string, branch: string, sha: string): Promise<void>;
}

/** The lines `git diff --raw` writes for a commit's files: their paths, and those added or changed as links. */
export function rawFiles(out: string): { files: string[]; links: string[] } {
  const files: string[] = [];
  const links: string[] = [];
  for (const line of out.split("\n")) {
    const m = /^:(\d{6}) (\d{6}) \S+ \S+ ([ACMRTUX])\d*\t(.+)$/.exec(line);
    if (!m) continue;
    files.push(m[4]);
    if (m[2] === "120000") links.push(m[4]);
  }
  return { files, links };
}

/** The lines a patch adds (without their "+"). */
export function addedLines(patch: string): string[] {
  return patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++ ")).map((l) => l.slice(1));
}

export function deliveryGit(run: Runner = spawnGit): DeliveryGit {
  const git = async (root: string, args: string[], doing: string, timeout = LOCAL): Promise<string> => {
    const ran = await run(args, root, timeout, true);
    if (ran.code !== 0) throw new Error(gitProblem(ran, doing));
    return ran.out;
  };
  const quiet = async (root: string, args: string[]) => {
    const ran = await run(args, root, LOCAL);
    return ran.code === 0 ? ran.out.trim() : null;
  };
  const named = (branch: string) => {
    if (!isBranchName(branch)) throw new Error("That isn't a branch name.");
    return branch;
  };
  return {
    async slug(root) {
      const url = await quiet(root, ["remote", "get-url", "origin"]);
      return url ? githubSlug(url) : null;
    },
    async base(root) {
      const ref = await quiet(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
      if (ref?.startsWith("origin/")) return ref.slice("origin/".length);
      for (const b of ["main", "master"]) if (await quiet(root, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`])) return b;
      return null;
    },
    async fetch(root, base) {
      await git(root, ["fetch", "--quiet", "origin", `refs/heads/${named(base)}:refs/remotes/origin/${base}`], `fetch ${base}`, NETWORK);
    },
    async has(root, branch) {
      return (await quiet(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${named(branch)}`])) !== null;
    },
    async head(root, branch) {
      return (await git(root, ["rev-parse", `refs/heads/${named(branch)}`], "read the branch")).trim();
    },
    async pending(root, tip, base) {
      const range = `refs/remotes/origin/${named(base)}..${/^[0-9a-f]{40}$/.test(tip) ? tip : `refs/heads/${named(tip)}`}`;
      const shas = (await git(root, ["rev-list", "--reverse", range], "list the branch's commits")).split("\n").filter(Boolean);
      if (shas.length > MAX_PUSHED) throw new Error(`The branch has ${shas.length} commits that aren't on ${base}; more than ${MAX_PUSHED} aren't delivered from here.`);
      const out: PushedCommit[] = [];
      let lines = 0;
      for (const sha of shas) {
        const message = await git(root, ["log", "-1", "--format=%B", sha], "read a commit");
        // against its first parent, so a merge reads as what it brings onto the branch
        const { files, links } = rawFiles(await git(root, ["diff", "--raw", "--no-renames", "--no-abbrev", `${sha}^`, sha], "read a commit"));
        const added = addedLines(await git(root, ["diff", "--no-renames", "--unified=0", "--no-color", "--no-ext-diff", `${sha}^`, sha], "read a commit"));
        lines += added.length;
        if (lines > MAX_ADDED_LINES) throw new Error(`The branch adds more than ${MAX_ADDED_LINES} lines; deliver it from a terminal after checking it.`);
        out.push({ sha, message: message.replace(/\s+$/, ""), added, files, links });
      }
      return out;
    },
    async names(root) {
      const out: string[] = [];
      for (const key of ["user.name", "user.email"]) {
        const v = await quiet(root, ["config", key]);
        if (v) out.push(v);
      }
      return out;
    },
    async push(root, branch, sha) {
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("That isn't a commit.");
      await git(root, ["push", "--quiet", "origin", `${sha}:refs/heads/${named(branch)}`], `push ${branch}`, NETWORK);
    },
  };
}

/** The demo's git: every project is on GitHub as acme/<folder>, its branch has one commit, and pushing does nothing. */
export function demoDeliveryGit(): DeliveryGit {
  const name = (root: string) => root.split("/").filter(Boolean).pop() ?? "app";
  return {
    slug: async (root) => `acme/${name(root)}`,
    base: async () => "main",
    fetch: async () => {},
    has: async () => true,
    head: async () => DEMO_HEAD,
    pending: async (_root, branch) => [{ sha: DEMO_HEAD, message: `Add the work of ${branch}.`, added: [], files: [], links: [] }],
    names: async () => [],
    push: async () => {},
  };
}
