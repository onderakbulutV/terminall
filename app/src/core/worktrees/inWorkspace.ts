import { WORKTREE_KINDS, type WorkspaceWorktreeArgs, type WorkspaceWorktreeOutcome, type WorkspaceWorktreeStart,
  type WorktreeKind, type WorktreeRemoveCheck, type WorktreeRemoveOutcome } from "@shared/worktree";
import type { Workspace, WorktreeRecord } from "@shared/workspaces";
import { problemText } from "@shared/problems";
import { create } from "./create";
import { copyEnvFiles, envFiles } from "./envFiles";
import { canonical, isDir } from "./paths";
import { preview } from "./preview";
import { branchExists, firstLine, query, worktreeList } from "./queries";
import { spawnGit, type Runner, type WorktreeDeps } from "./run";

const REMOVE_TIMEOUT = 60;
const isKind = (kind: string): kind is WorktreeKind => WORKTREE_KINDS.some(([k]) => k === kind);

const folderOf = (workspaces: Workspace[], id: string, folder: string): boolean =>
  workspaces.some((w) => w.id === id && w.folders.includes(folder));

const recordOf = (workspaces: Workspace[], id: string, path: string): WorktreeRecord | null =>
  workspaces.find((w) => w.id === id)?.worktrees?.find((t) => t.path === path) ?? null;

export async function startIn(workspaces: Workspace[], id: string, folder: string, deps: WorktreeDeps): Promise<WorkspaceWorktreeStart> {
  if (!folderOf(workspaces, id, folder)) return { ok: false, error: "This workspace no longer has that folder." };
  const p = await preview(folder, deps);
  if (!p.ok) return p;
  const { ok: _, ...shown } = p;
  return { ok: true, preview: shown, envFiles: await envFiles(p.source, deps.run ?? spawnGit) };
}

export async function createIn(workspaces: Workspace[], args: WorkspaceWorktreeArgs, deps: WorktreeDeps): Promise<WorkspaceWorktreeOutcome> {
  if (!isKind(args.kind)) return { error: "Choose Terminal, Claude Code or Codex." };
  if (!folderOf(workspaces, args.workspace, args.folder)) return { error: "This workspace no longer has that folder. Open the form again." };
  const now = await preview(args.folder, deps);
  if (!now.ok || now.source !== args.source) return { error: "The workspace's checkout has changed. Open the form again." };
  const run = deps.run ?? spawnGit;
  const result = await create(now.source, args.base, args.branch, args.destination, deps);
  const created = result.status === "created";
  const copied = created && args.copyEnv ? await copyEnvFiles(now.source, result.path, await envFiles(now.source, run), run) : [];
  const { status, message, path, errors } = result;
  return { result: { status, message, path, ...(errors ? { errors } : {}) }, launch: created ? { folder: path, agent: args.kind } : null,
    branch: result.branch, source: result.source, copied };
}

async function defaultBranch(run: Runner, source: string): Promise<string> {
  const remote = (await query(run, source, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")).out.trim();
  if (remote) return remote;
  for (const name of ["main", "master"]) if (await branchExists(run, source, name)) return name;
  return "";
}

// git cherry compares patches, so a branch merged with --rebase or as its own commits counts as merged.
async function mergedIntoMain(run: Runner, source: string, branch: string): Promise<boolean> {
  const main = await defaultBranch(run, source);
  if (!main || !branch || main === branch || main.endsWith(`/${branch}`)) return false;
  const r = await query(run, source, "cherry", main, branch);
  return r.code === 0 && !r.out.split("\n").some((line) => line.startsWith("+"));
}

type Located = { ok: true; record: WorktreeRecord; listed: boolean } | { ok: false; error: string };

async function locate(workspaces: Workspace[], id: string, path: string, run: Runner): Promise<Located> {
  const record = recordOf(workspaces, id, path);
  if (!record) return { ok: false, error: "terminALL didn't make this worktree, so it doesn't remove it." };
  const list = await worktreeList(run, record.source);
  if (!list) return { ok: false, error: "Git's list of worktrees couldn't be read." };
  const at = canonical(record.path);
  if (list[0]?.path === at || canonical(record.source) === at) return { ok: false, error: "The main checkout can't be removed." };
  return { ok: true, record, listed: list.some((t) => t.path === at) };
}

export async function removeCheck(workspaces: Workspace[], id: string, path: string, deps: WorktreeDeps): Promise<WorktreeRemoveCheck> {
  const run = deps.run ?? spawnGit;
  const found = await locate(workspaces, id, path, run);
  if (!found.ok) return found;
  const { record } = found;
  const merged = await mergedIntoMain(run, record.source, record.branch);
  const main = await defaultBranch(run, record.source);
  const own = main ? Number((await query(run, record.source, "rev-list", "--count", `${main}..${record.branch}`)).out.trim()) || 0 : 0;
  if (!found.listed || !isDir(record.path)) return { ok: true, branch: record.branch, changes: 0, unpushed: 0, merged, own };
  const status = await query(run, record.path, "status", "--porcelain");
  const unpushed = await query(run, record.path, "rev-list", "--count", "HEAD", "--not", "--remotes", ...(main ? [main] : []));
  return { ok: true, branch: record.branch, changes: status.out.split("\n").filter(Boolean).length,
    unpushed: Number(unpushed.out.trim()) || 0, merged, own };
}

export async function removeIn(workspaces: Workspace[], id: string, path: string, deps: WorktreeDeps): Promise<WorktreeRemoveOutcome> {
  const run = deps.run ?? spawnGit;
  const found = await locate(workspaces, id, path, run);
  if (!found.ok) return found;
  const { record } = found;
  try {
    const args = found.listed && isDir(record.path) ? ["worktree", "remove", "--force", record.path] : ["worktree", "prune"];
    const r = await run(args, record.source, REMOVE_TIMEOUT, true);
    if (r.code !== 0) return { ok: false, error: `Git couldn't remove the worktree: ${firstLine(r.err) || "it gave no reason."}` };
  } catch (e) {
    return { ok: false, error: `Git couldn't remove the worktree: ${problemText(e)}` };
  }
  if (!(await mergedIntoMain(run, record.source, record.branch))) return { ok: true, branchDeleted: false };
  try {
    return { ok: true, branchDeleted: (await run(["branch", "-D", record.branch], record.source, REMOVE_TIMEOUT, true)).code === 0 };
  } catch {
    return { ok: true, branchDeleted: false };
  }
}
