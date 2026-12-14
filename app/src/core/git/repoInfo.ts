// What the Git panel shows about one repository: its branch, how far it is from its upstream, where its origin is,
// and when it last fetched.
import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { readGit, type Git } from "./run";

export interface BranchInfo {
  /** null when HEAD is detached. */
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
}

/** The branch lines of `git status --porcelain=v2 --branch` ("# branch.head main", "# branch.ab +1 -2"). */
export function parseBranch(out: string): BranchInfo {
  const info: BranchInfo = { branch: null, upstream: null, ahead: 0, behind: 0 };
  for (const line of out.split("\n")) {
    if (!line.startsWith("# branch.")) continue;
    const [key, ...rest] = line.slice("# branch.".length).split(" ");
    const value = rest.join(" ");
    if (key === "head") info.branch = value === "(detached)" ? null : value;
    else if (key === "upstream") info.upstream = value || null;
    else if (key === "ab") {
      const m = /^\+(\d+) -(\d+)$/.exec(value);
      if (m) [info.ahead, info.behind] = [Number(m[1]), Number(m[2])];
    }
  }
  return info;
}

/** "owner/name" for a GitHub remote URL (https, ssh or git@ form); null for any other host. */
export function githubSlug(url: string): string | null {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i
    .exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** When the repository last fetched (git writes FETCH_HEAD on every fetch and pull), in ms; null when it never has. */
export function lastFetch(root: string, git: Git = readGit): number | null {
  const where = git(root, ["rev-parse", "--git-path", "FETCH_HEAD"]);
  if (!where.ok || !where.out.trim()) return null;
  const path = where.out.trim();
  try {
    return statSync(isAbsolute(path) ? path : join(root, path)).mtimeMs;
  } catch {
    return null;
  }
}

/** The repository's branch, its origin (on GitHub or not) and when it last fetched. */
export function repoInfo(root: string, git: Git = readGit): BranchInfo & { github: string | null; origin: boolean; fetched: number | null } {
  const status = git(root, ["status", "--porcelain=v2", "--branch", "--untracked-files=no"]);
  const origin = git(root, ["remote", "get-url", "origin"]);
  return { ...parseBranch(status.ok ? status.out : ""), github: origin.ok ? githubSlug(origin.out) : null, origin: origin.ok,
    fetched: origin.ok ? lastFetch(root, git) : null };
}
