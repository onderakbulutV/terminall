// The Git panel's shapes: the repositories of your workspaces and sessions, each with its branch and uncommitted
// changes, and what the panel opens in the side panel. The window names a repository by its id, never by its path.

/** One uncommitted change in a repository. */
export interface GitFileRow {
  /** Relative to the repository's folder. */
  path: string;
  /** The previous name of a renamed file. */
  old: string | null;
  /** M A D R ?? (see BADGES in changes.ts). */
  badge: string;
  adds: string | null;
  dels: string | null;
  /** Some of it is staged for the next commit, and some of it isn't (a file can be both). */
  staged: boolean;
  unstaged: boolean;
}

/** A name git takes for a branch (git checks it again): letters, digits, -, _, . and /, not starting with - or /,
 *  with no "..", "//" or "@{", and not ending in ".", "/" or ".lock". */
export function isBranchName(name: string): boolean {
  return /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock$)[A-Za-z0-9._/-]{1,200}(?<![./])$/.test(name) && !name.startsWith("/");
}

/** A branch name an agent may give its work: English, lowercase, a prefix (feature/, fix/, docs/, refactor/ or test/)
 *  and two to eight words joined by hyphens, at most 60 characters ("feature/csv-export-for-orders"); "" otherwise. */
export function agentBranchName(text: unknown): string {
  const name = typeof text === "string" ? text.trim() : "";
  return name.length <= 60 && /^(feature|fix|docs|refactor|test)\/[a-z0-9]+(?:-[a-z0-9]+){1,7}$/.test(name) ? name : "";
}

/** A repository's branches, for the branch picker. */
export interface BranchList {
  current: string | null;
  /** Local branches, the current one first. */
  local: string[];
  /** Branches on origin with no local branch of their name. */
  remote: string[];
  /** Where pull requests go by default. */
  base: string;
}

/** A repository in the Git panel. */
export interface GitRepoRow {
  id: string;
  name: string;
  /** Its folder, absolute: the window groups the repositories under the workspaces holding them. */
  root: string;
  /** Its folder for showing, with ~ for the home folder. */
  path: string;
  /** The branch checked out; null when HEAD is detached. */
  branch: string | null;
  /** The branch it tracks ("origin/main"), if any. */
  upstream: string | null;
  /** Commits on the branch that its upstream doesn't have, and the other way round. */
  ahead: number;
  behind: number;
  /** "owner/name" when its origin is on GitHub. */
  github: string | null;
  /** It has an origin to fetch from and push to. */
  origin: boolean;
  /** When it last fetched from its remote (ms since 1970), or null when it never has. */
  fetched: number | null;
  files: GitFileRow[];
  /** Changes not listed (a repository lists at most a few hundred). */
  more: number;
}

export interface GitReposView {
  repos: GitRepoRow[];
}

/** What a Git tab shows: the source control view, a changed file's diff, a pull request, or a new pull request. */
export type GitTarget =
  | { kind: "panel" }
  | { kind: "file"; repo: string; path: string }
  | { kind: "pull"; repo: string; number: number }
  | { kind: "newPull"; repo: string };
