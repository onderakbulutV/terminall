// What a new worktree made from the checkout around a folder would start from. Writes nothing.
import { basename, dirname, join } from "node:path";
import { expandHome, isDir, lexists } from "./paths";
import { branchExists, COMMIT_ID, query, toplevel } from "./queries";
import { spawnGit, type Runner, type WorktreeDeps } from "./run";

export type Preview =
  | { ok: true; source: string; repo: string; base: string; short: string; subject: string; branch: string | null;
      detached: boolean; suggestedBranch: string; suggestedDestination: string }
  | { ok: false; error: string };

/** The checkout around `folder`, its HEAD commit (the new worktree's base) and a suggested branch and folder. */
export async function preview(folder: string, deps: WorktreeDeps): Promise<Preview> {
  const run = deps.run ?? spawnGit;
  const dir = expandHome(folder || "", deps.home);
  if (!dir || !isDir(dir)) return { ok: false, error: "This folder no longer exists." };
  const source = await toplevel(run, dir);
  if (!source) return { ok: false, error: "This folder isn't inside a Git repository, so a worktree can't be made from it." };
  const head = await query(run, source, "rev-parse", "--verify", "--quiet", "HEAD^{commit}");
  const base = head.out.trim();
  if (head.code !== 0 || !COMMIT_ID.test(base)) {
    return { ok: false, error: "This repository has no commits yet. Make a first commit, then try again." };
  }
  const sym = await query(run, source, "symbolic-ref", "--quiet", "--short", "HEAD");
  const branch = sym.code === 0 && sym.out.trim() ? sym.out.trim() : null;
  const subject = (await query(run, source, "log", "-1", "--format=%s", base)).out.trim();
  const suggested = await suggestBranch(run, source);
  return { ok: true, source, repo: basename(source), base, short: base.slice(0, 7), subject, branch,
    detached: branch === null, suggestedBranch: suggested, suggestedDestination: suggestDestination(source, suggested) };
}

/** A sibling of the source checkout named after it and the branch: ~/code/app -> ~/code/app-<branch>. */
export function suggestDestination(source: string, branch: string): string {
  const slug = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "worktree";
  return join(dirname(source), `${basename(source)}-${slug}`);
}

/** The first worktree-<n> with no branch and no folder of that name yet. */
async function suggestBranch(run: Runner, source: string): Promise<string> {
  for (let n = 1; n < 100; n++) {
    const name = `worktree-${n}`;
    if (!(await branchExists(run, source, name)) && !lexists(suggestDestination(source, name))) return name;
  }
  return "worktree";
}
