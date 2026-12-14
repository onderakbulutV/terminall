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
  files: GitFileRow[];
  /** Changes not listed (a repository lists at most a few hundred). */
  more: number;
}

export interface GitReposView {
  repos: GitRepoRow[];
}

/** What the Git tab in the side panel shows: a changed file's diff, or a pull request. */
export type GitTarget = { kind: "file"; repo: string; path: string } | { kind: "pull"; repo: string; number: number };
