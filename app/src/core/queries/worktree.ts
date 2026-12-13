// The worktree form's queries: where a new worktree would start from (for the selected row), and creating it
// (git may take up to two minutes; the query just answers later, so nothing waits on it).
import type { WorktreeCreateArgs, WorktreeOutcome, WorktreeStart } from "@shared/worktree";
import type { Session } from "../claude/session";
import { createForSession } from "../worktrees/forSession";
import { preview } from "../worktrees/preview";
import type { WorktreeDeps } from "../worktrees/run";

/** The form's starting point for session `sid`. Writes nothing. */
export async function worktreeStart(sid: string, sessions: Session[], deps: WorktreeDeps): Promise<WorktreeStart> {
  const s = sessions.find((x) => x.sid === sid);
  if (!s) return { ok: false, error: "Select a session first: the new worktree starts from its folder." };
  if (!s.cwd) return { ok: false, error: `${s.name} has no folder to start a worktree from.` };
  const p = await preview(s.cwd, deps);
  if (!p.ok) return { ok: false, error: p.error };
  const { source, repo, base, short, subject, branch, detached, suggestedBranch, suggestedDestination } = p;
  return { ok: true, name: s.name, kind: s.agent,
    preview: { source, repo, base, short, subject, branch, detached, suggestedBranch, suggestedDestination } };
}

/** Creates the worktree a confirmed form asks for; the row's folder is looked up again now. */
export async function worktreeCreate(args: WorktreeCreateArgs, sessions: Session[], deps: WorktreeDeps): Promise<WorktreeOutcome> {
  const folder = sessions.find((x) => x.sid === args.sid)?.cwd ?? "";
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const outcome = await createForSession({ folder, source: text(args.source), base: text(args.base), branch: text(args.branch),
    destination: text(args.destination), kind: text(args.kind) }, deps);
  if ("error" in outcome) return outcome;
  const { status, message, path, errors } = outcome.result;
  return { result: { status, message, path, ...(errors ? { errors } : {}) }, launch: outcome.launch };
}
