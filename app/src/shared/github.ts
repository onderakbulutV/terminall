// GitHub in source control: the user's own GitHub CLI (gh) sign-in and the pull requests of their repositories on
// GitHub. terminALL stores no token.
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
  /** The commit its branch is at now ("" when GitHub didn't say). */
  headSha: string;
}

/** A check on a pull request's latest commit: gh's bucket for it, and the Actions run it belongs to (0 when it isn't one). */
export interface CheckRun {
  name: string;
  bucket: "pass" | "fail" | "pending" | "skipping" | "cancel" | "";
  run: number;
}

/** An unresolved review thread on a pull request: where it is and what was said, oldest first. */
export interface ReviewThread {
  id: string;
  path: string;
  line: number;
  comments: { author: string; association: string; body: string }[];
}

/** What the rules on a branch ask of a pull request into it. */
export interface BranchRules {
  /** Changes reach it only through a pull request. */
  pullRequests: boolean;
  /** Approving reviews it needs (an author can't approve their own). */
  approvals: number;
  /** The ways it may be merged; empty when the rules don't say (any the repository allows). */
  methods: MergeMethod[];
  /** Checks that must pass first, by name. */
  checks: string[];
}

export interface PullsView {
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
