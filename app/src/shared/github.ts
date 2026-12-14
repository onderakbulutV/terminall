// GitHub in the Git panel: the user's own GitHub CLI (gh) sign-in, the repositories they let terminALL use it for,
// and those repositories' pull requests. terminALL stores no token.
import type { DiffLine } from "./changes";

export interface GitHubStatus {
  /** gh is installed (found on PATH or where its installers put it). */
  cli: boolean;
  /** The account gh is signed in to, or null. */
  account: string | null;
  /** Why it can't be used, in plain words ("" when it can). */
  problem: string;
}

/** The checks on a pull request's latest commit, in one word. */
export type ChecksState = "passing" | "failing" | "pending" | "none";

export interface PullRow {
  number: number;
  title: string;
  author: string;
  /** The branch it merges, and the one it merges into. */
  head: string;
  base: string;
  state: "open" | "merged" | "closed";
  draft: boolean;
  /** ISO times. */
  updated: string;
  merged: string | null;
  additions: number;
  deletions: number;
  /** "approved", "changes requested", "review required" or "". */
  review: string;
  checks: ChecksState;
}

export interface PullCheck {
  name: string;
  state: "passing" | "failing" | "pending" | "skipped";
}

export interface PullDetail extends PullRow {
  body: string;
  url: string;
  /** Whether GitHub says it can be merged now: "yes", "no" (conflicts or blocked) or "unknown" (still working it out). */
  mergeable: "yes" | "no" | "unknown";
  /** Why it can't be merged, in plain words ("" when it can, or GitHub doesn't say). */
  blocked: string;
  files: { path: string; additions: number; deletions: number }[];
  checkList: PullCheck[];
}

export interface PullsView {
  /** Whether you let terminALL use GitHub for this repository. */
  allowed: boolean;
  /** "owner/name", or null when its origin isn't on GitHub. */
  slug: string | null;
  open: PullRow[];
  merged: PullRow[];
}

/** How a pull request is merged: a merge commit, its commits squashed into one, or rebased onto the base branch. */
export type MergeMethod = "merge" | "squash" | "rebase";
export const MERGE_METHODS: readonly MergeMethod[] = ["merge", "squash", "rebase"];

/** A pull request to open: the branch it merges (already pushed) into `base`. */
export interface NewPull {
  head: string;
  base: string;
  title: string;
  body: string;
  draft: boolean;
}

export interface PullDiff {
  lines: DiffLine[];
  more: number;
}
