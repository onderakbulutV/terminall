// "Create worktree and open session": what the form shows and sends, and what comes back. The dashboard
// thread checks every field, runs git and says where the new session opens; the window opens its own tab there.

/** Session types a new worktree can be opened with, and the form's label for each. */
export const WORKTREE_KINDS = [["terminal", "Terminal"], ["claude", "Claude Code"], ["codex", "Codex"]] as const;
export type WorktreeKind = (typeof WORKTREE_KINDS)[number][0];

export const kindLabel = (kind: string): string => WORKTREE_KINDS.find(([k]) => k === kind)?.[1] ?? kind;

/** The checkout the form starts from: its HEAD (the new worktree's base) and a suggested branch and folder. */
export interface WorktreePreview {
  source: string;
  repo: string;
  base: string;
  short: string;
  subject: string;
  branch: string | null;
  detached: boolean;
  suggestedBranch: string;
  suggestedDestination: string;
}

/** What the form opens with, for the row selected when it opened. */
export type WorktreeStart =
  | { ok: true; name: string; kind: WorktreeKind; preview: WorktreePreview }
  | { ok: false; error: string };

/** A confirmed form. The source folder is looked up again from the row (`sid`), never taken from here. */
export interface WorktreeCreateArgs {
  sid: string;
  source: string;
  base: string;
  branch: string;
  destination: string;
  kind: string;
}

export type WorktreeField = "source" | "branch" | "destination";

export interface WorktreeResult {
  status: "created" | "rejected" | "uncertain";
  message: string;
  /** The folder Git reported (created) or the one asked for. */
  path: string;
  /** Rejected by the checks, per field. */
  errors?: Partial<Record<WorktreeField, string>>;
}

/** Where the new session opens: the folder Git reported, and what starts there. */
export interface WorktreeLaunch {
  folder: string;
  agent: WorktreeKind;
}

export type WorktreeOutcome = { error: string } | { result: WorktreeResult; launch: WorktreeLaunch | null };

export type WorkspaceWorktreeStart =
  | { ok: true; preview: WorktreePreview; envFiles: string[] }
  | { ok: false; error: string };

export interface WorkspaceWorktreeArgs {
  workspace: string;
  folder: string;
  source: string;
  base: string;
  branch: string;
  destination: string;
  kind: string;
  copyEnv: boolean;
}

export type WorkspaceWorktreeOutcome =
  | { error: string }
  | { result: WorktreeResult; launch: WorktreeLaunch | null; branch: string; source: string; copied: string[] };

export type WorktreeRemoveCheck =
  | { ok: true; branch: string; changes: number; unpushed: number; merged: boolean; own: number }
  | { ok: false; error: string };

export type WorktreeRemoveOutcome = { ok: true; branchDeleted: boolean } | { ok: false; error: string };

/** A sibling of the source checkout named after it and the branch: ~/code/app -> ~/code/app-<branch>. */
export function suggestDestination(source: string, branch: string): string {
  const slug = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "worktree";
  const cut = source.lastIndexOf("/");
  return `${source.slice(0, cut)}/${source.slice(cut + 1)}-${slug}`;
}
