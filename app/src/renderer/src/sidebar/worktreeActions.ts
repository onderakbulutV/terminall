import type { SessionRow } from "@shared/dashboard";
import { isInside, type Workspace, type WorktreeRecord } from "@shared/workspaces";
import { askToConfirm } from "../dialogs/confirm";
import { fail, succeed } from "../feedback/feedback";
import { useDashboard } from "../store/dashboard";
import { terminalTabs, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { launchIn, type SessionKind } from "../terminal/launch";
import { terminals } from "../terminal/sessions";
import { removeWarning } from "./worktreeWords";
import { useChats } from "../store/chats";
import { refreshGitRepos } from "../git/sharedRepos";

const KIND_NAME: Record<SessionKind, string> = { claude: "Claude Code", codex: "Codex", terminal: "Terminal" };

/** Opens Claude Code, Codex or a shell in `folder`, in a new tab listed under `workspace`. */
export function openIn(workspace: string | undefined, folder: string, kind: SessionKind, name: string): void {
  terminals.open({ launch: launchIn(folder, kind), name: `${KIND_NAME[kind]} · ${name}`, workspace });
}

export async function removeWorktree(w: Workspace, t: WorktreeRecord): Promise<void> {
  const reply = await window.terminall.queries.query("worktreeRemoveCheck", { workspace: w.id, path: t.path });
  const check = reply.ok ? reply.result : { ok: false as const, error: reply.error };
  if (!check.ok) return fail(check.error, "Couldn't remove the worktree");
  const rows: SessionRow[] = useDashboard.getState().state?.sessions ?? [];
  const inIt = (cwd: string | undefined) => !!cwd && isInside(cwd, t.path);
  const tabs = terminalTabs(useTabs.getState().tabs).filter((tab) =>
    inIt(terminals.get(tab.id)?.cwd) || rows.some((r) => r.live && r.terminal === tab.id && inIt(r.cwd)));
  const chats = Object.values(useChats.getState().chats).filter((c) => c.status !== "ended" && inIt(c.cwd));
  const outside = rows.filter((r) => r.live && !r.terminal && inIt(r.cwd)).map((r) => r.name);
  const yes = await askToConfirm({ title: `Remove the worktree ${t.branch}?`, body: removeWarning(check, tabs.length + chats.length, outside),
    confirm: "Remove", danger: true });
  if (!yes) return;
  const done = await window.terminall.queries.query("worktreeRemove", { workspace: w.id, path: t.path });
  const outcome = done.ok ? done.result : { ok: false as const, error: done.error };
  if (!outcome.ok) return fail(outcome.error, "Couldn't remove the worktree");
  for (const tab of tabs) terminals.close(tab.id);
  for (const c of chats) void window.terminall.chat.close(c.id);
  void refreshGitRepos();
  await useWorkspaces.getState().dropWorktree(w.id, t.path);
  succeed(`Removed the worktree ${t.branch}`, outcome.branchDeleted ? "Its branch was deleted too." : "Its branch is kept.");
}

export async function removeWorkspace(w: Workspace): Promise<void> {
  const n = w.worktrees?.length ?? 0;
  if (n && !(await askToConfirm({ title: `Remove the workspace ${w.name}?`,
    body: `Its ${n === 1 ? "worktree stays" : `${n} worktrees stay`} on disk with ${n === 1 ? "its branch" : "their branches"}, but terminALL won't list ${n === 1 ? "it" : "them"} any more. To delete ${n === 1 ? "it" : "them"}, remove ${n === 1 ? "it" : "them"} here first.`,
    confirm: "Remove workspace", danger: true }))) return;
  await useWorkspaces.getState().remove(w.id);
}
