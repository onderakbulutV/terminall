// The worktree form's rules, without the page: its fields, the folder that follows the branch until it is edited,
// and what an answer from the dashboard thread means for the form. DOM-free, so it is tested in node.
import { kindLabel, suggestDestination, type WorktreeField, type WorktreeKind, type WorktreeLaunch, type WorktreeOutcome,
  type WorktreePreview } from "@shared/worktree";

export interface WorktreeForm {
  branch: string;
  dest: string;
  /** The folder was typed by hand: it no longer follows the branch. */
  destEdited: boolean;
  kind: WorktreeKind;
}

export const startForm = (preview: WorktreePreview, kind: WorktreeKind): WorktreeForm =>
  ({ branch: preview.suggestedBranch, dest: preview.suggestedDestination, destEdited: false, kind });

/** A new branch name; the folder follows it until it is edited. */
export const withBranch = (form: WorktreeForm, branch: string, source: string): WorktreeForm =>
  ({ ...form, branch, dest: form.destEdited ? form.dest : suggestDestination(source, branch.trim()) });

export const withDest = (form: WorktreeForm, dest: string): WorktreeForm => ({ ...form, dest, destEdited: true });

export type FormErrors = Partial<Record<WorktreeField | "form", string>>;

/** What an answer means: open the session, show errors in the form, or say the outcome is unclear. */
export type Settled =
  | { kind: "created"; launch: WorktreeLaunch; message: string }
  | { kind: "rejected"; errors: FormErrors; message: string }
  | { kind: "uncertain"; message: string };

export function settle(outcome: WorktreeOutcome): Settled {
  if ("error" in outcome) return { kind: "rejected", errors: { form: outcome.error }, message: outcome.error };
  const { result, launch } = outcome;
  if (result.status === "created" && launch) {
    return { kind: "created", launch, message: `Worktree created at ${result.path}. ${kindLabel(launch.agent)} opened there.` };
  }
  if (result.status === "rejected") {
    return { kind: "rejected", errors: result.errors ? { ...result.errors } : { form: result.message }, message: result.message };
  }
  return { kind: "uncertain", message: result.message };
}
