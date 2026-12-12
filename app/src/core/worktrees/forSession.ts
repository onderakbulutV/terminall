// "Create worktree and open session": checks the request again, creates the worktree and says where the new
// session should open. The app opens its own terminal tab there.
import { create, type CreateResult } from "./create";
import { preview } from "./preview";
import type { WorktreeDeps } from "./run";

/** Session types a new worktree can be opened with, and the form's label for each. */
export const WORKTREE_KINDS = [["terminal", "Terminal"], ["claude", "Claude Code"], ["codex", "Codex"]] as const;
export type WorktreeKind = (typeof WORKTREE_KINDS)[number][0];

export interface WorktreeRequest {
  folder: string;          // the selected row's folder, looked up again now ("" when the row is gone)
  source: string;          // the checkout the form showed
  base: string;
  branch: string;
  destination: string;
  kind: string;
}

/** Where to open the new session: the folder Git reported (never one from the page) and what to start there. */
export interface SessionLaunch {
  folder: string;
  agent: WorktreeKind;
}

export type WorktreeOutcome = { error: string } | { result: CreateResult; launch: SessionLaunch | null };

const isKind = (kind: string): kind is WorktreeKind => WORKTREE_KINDS.some(([k]) => k === kind);

/** Creates the worktree a confirmed form asks for, if the row is still in the checkout the form showed. */
export async function createForSession(req: WorktreeRequest, deps: WorktreeDeps): Promise<WorktreeOutcome> {
  const kind = req.kind;
  if (!isKind(kind)) return { error: "Choose Terminal, Claude Code or Codex." };
  const stale = (message: string): WorktreeOutcome => ({ launch: null, result: { status: "rejected", message, retry: true,
    path: req.destination, branch: req.branch, base: req.base, source: req.source } });
  if (!req.folder) {
    return stale("The row this form was opened for is no longer listed. Close the form and open it again from a listed row.");
  }
  const now = await preview(req.folder, deps);
  if (!now.ok || now.source !== req.source) {
    return stale("That row is no longer in the checkout this form shows. Close the form and open it again.");
  }
  const result = await create(req.source, req.base, req.branch, req.destination, deps);
  return { result, launch: result.status === "created" ? { folder: result.path, agent: kind } : null };
}
