// Read-only git questions about a repository and its worktrees.
import { canonical } from "./paths";
import type { Ran, Runner } from "./run";

export const READ_TIMEOUT = 10; // seconds for each read-only git query
/** A full commit id (SHA-1 or SHA-256). */
export const COMMIT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** A worktree as `git worktree list --porcelain` lists it. */
/** The lock reason of a read-only helper's copy: such a copy is terminALL's own, and isn't listed. */
export const HELPER_LOCK = "terminALL read-only helper";

export interface WorktreeEntry {
  path: string;            // canonical
  head: string | null;
  branch: string | null;   // without refs/heads/
  locked: boolean;
  prunable: boolean;
}

/** A read-only query; a failure to start or a timeout reads as an error (code -1). */
export async function query(run: Runner, cwd: string, ...args: string[]): Promise<Ran> {
  try {
    return await run(args, cwd, READ_TIMEOUT);
  } catch (e) {
    return { code: -1, out: "", err: e instanceof Error ? e.message : String(e) };
  }
}

/** The canonical root of the checkout that contains `folder`, or null outside git. */
export async function toplevel(run: Runner, folder: string): Promise<string | null> {
  const r = await query(run, folder, "rev-parse", "--show-toplevel");
  const top = r.out.trim();
  return r.code === 0 && top ? canonical(top) : null;
}

/** Whether a local branch exists, or null when git couldn't answer. */
export async function branchExists(run: Runner, source: string, name: string): Promise<boolean | null> {
  const r = await query(run, source, "show-ref", "--verify", "--quiet", `refs/heads/${name}`);
  return r.code === 0 ? true : r.code === 1 ? false : null;
}

/** Git's list of the repository's worktrees, or null when it couldn't be read. A read-only helper's copy is left out. */
export async function worktreeList(run: Runner, source: string): Promise<WorktreeEntry[] | null> {
  const r = await query(run, source, "worktree", "list", "--porcelain");
  if (r.code !== 0) return null;
  const items: WorktreeEntry[] = [];
  const helpers = new Set<WorktreeEntry>();
  let cur: WorktreeEntry | null = null;
  for (const line of r.out.split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: canonical(line.slice(9)), head: null, branch: null, locked: false, prunable: false };
      items.push(cur);
    } else if (!cur) {
      continue;
    } else if (line.startsWith("HEAD ")) {
      cur.head = line.slice(5);
    } else if (line.startsWith("branch ")) {
      cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
    } else if (line === "locked" || line.startsWith("locked ")) {
      cur.locked = true;
      if (line.slice(7) === HELPER_LOCK) helpers.add(cur);
    } else if (line === "prunable" || line.startsWith("prunable ")) {
      cur.prunable = true;
    }
  }
  return items.filter((w) => !helpers.has(w));
}

/** The first line of git's error text, without "fatal:" or "error:". */
export function firstLine(err: string): string {
  for (const raw of err.split("\n")) {
    const line = raw.trim();
    if (line) return line.replace(/^(fatal|error):\s*/, "");
  }
  return "";
}
