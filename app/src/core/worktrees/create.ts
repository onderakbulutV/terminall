// Making the worktree: `git worktree add -b <branch> <destination> <base>` with a time limit, then reading
// Git's worktree list to say whether the checkout was created, was rejected, or is in an unknown state.
// Nothing is ever removed: a partial checkout stays where it is for the user to look at.
import { canonical, lexists } from "./paths";
import { branchExists, COMMIT_ID, firstLine, query, toplevel, worktreeList } from "./queries";
import { GitTimeout, spawnGit, type Ran, type Runner, type WorktreeDeps } from "./run";
import { validate, type FieldErrors } from "./validate";
import { problemText } from "@shared/problems";

export const CREATE_TIMEOUT = 120; // seconds for `git worktree add`, which checks out every file

/** What is on disk when the outcome is uncertain. */
export interface Found {
  listed: boolean | null;      // Git lists a worktree at the path (null: the list couldn't be read)
  exists: boolean;
  branch: boolean | null;      // the new branch exists (null: unknown)
  head: string | null;
  locked: boolean;
}

export interface CreateResult {
  status: "created" | "rejected" | "uncertain";
  message: string;
  source: string;
  base: string;
  branch: string;
  path: string;
  retry: boolean;              // nothing was made, so the same request can be tried again
  errors?: FieldErrors;        // rejected by validation, per field
  detail?: string;             // Git's own error text
  leftBranch?: boolean;        // Git kept the new branch, unused, at the base commit
  found?: Found;               // uncertain only
}

type Base = Pick<CreateResult, "source" | "base" | "branch" | "path">;

/** Makes a new `branch` at commit `base`, checked out in `destination`, from the checkout at `source`. */
export async function create(source: string, base: string, branch: string, destination: string, deps: WorktreeDeps,
  timeout = CREATE_TIMEOUT): Promise<CreateResult> {
  const run = deps.run ?? spawnGit;
  const name = (branch || "").trim();
  const result: Base = { source, base, branch: name, path: destination };
  const rejected = (message: string, extra: Partial<CreateResult> = {}): CreateResult =>
    ({ ...result, status: "rejected", message, retry: true, ...extra });

  if (typeof base !== "string" || !COMMIT_ID.test(base)) return rejected("The starting commit is missing. Open the form again.");
  const checked = await validate(source, name, destination, deps);
  result.path = checked.destination;
  if (!checked.ok) return rejected(Object.values(checked.errors)[0] ?? "", { errors: checked.errors });
  result.source = canonical(source);
  if ((await query(run, result.source, "cat-file", "-e", `${base}^{commit}`)).code !== 0) {
    return rejected("The starting commit is no longer in this repository. Open the form again.");
  }

  let ran: Ran | null = null;
  try {
    ran = await run(["worktree", "add", "-b", name, result.path, base], result.source, timeout, true);
  } catch (e) {
    if (!(e instanceof GitTimeout)) return rejected("Couldn't run git.", { detail: problemText(e) });
  }
  const why = ran ? "Git stopped with an error part way through." : `Git didn't finish within ${Math.trunc(timeout)} seconds.`;
  if (ran && ran.code === 0) return inspect(run, result, true, "", firstLine(ran.err));
  const detail = ran ? firstLine(ran.err) : "";
  const made = await leftBehind(run, result, ran === null);
  if (made !== null) {
    const left = made === "branch"
      ? ` Git left the new branch ${name} behind at the starting commit; delete it with git branch -D ${name} or choose another name.`
      : "";
    if (!ran) return rejected(why + " No checkout was created, so you can try again." + left, { leftBranch: Boolean(left) });
    return rejected("Git couldn't create the worktree: " + (detail || "it gave no reason.") + left,
      { detail: ran.err.trim(), leftBranch: Boolean(left) });
  }
  return inspect(run, result, false, why, detail);
}

/** After a failed `git worktree add`, what this request provably made: "nothing", "branch" (Git makes the branch
 *  before the checkout and keeps it when the checkout fails), or null when that can't be told. */
async function leftBehind(run: Runner, r: Base, timedOut: boolean): Promise<"nothing" | "branch" | null> {
  const listed = await worktreeList(run, r.source);
  if (!listed || listed.some((w) => w.branch === r.branch)) return null;
  const exists = await branchExists(run, r.source, r.branch);
  if (exists === false) return "nothing";   // anything now at the path belongs to someone else
  if (exists === null || (timedOut && lexists(r.path))) return null;
  const tip = (await query(run, r.source, "rev-parse", "--verify", "--quiet", `refs/heads/${r.branch}^{commit}`)).out.trim();
  return tip === r.base ? "branch" : null;
}

/** Reads what's on disk after `git worktree add` and says created or uncertain. `confirmed`: git exited 0. */
async function inspect(run: Runner, r: Base, confirmed: boolean, why: string, detail: string): Promise<CreateResult> {
  const listed = await worktreeList(run, r.source);
  const entry = listed?.find((w) => w.path === r.path) ?? null;
  const found: Found = { listed: listed ? entry !== null : null, exists: lexists(r.path),
    branch: await branchExists(run, r.source, r.branch), head: entry?.head ?? null, locked: entry?.locked ?? false };
  if (entry && entry.branch === r.branch && entry.head === r.base && !entry.locked && found.exists) {
    const head = (await query(run, r.path, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")).out.trim();
    if (head === r.base && (await toplevel(run, r.path)) === r.path) {
      if (confirmed) return { ...r, status: "created", message: `Created ${r.path} on the new branch ${r.branch}.`, retry: false };
      // Git was cut off after the checkout was in place (a slow hook, say): it looks complete, but isn't confirmed.
      why += " The checkout looks complete, but Git didn't confirm it.";
    }
  }
  if (confirmed) why = "Git reported success, but the new checkout isn't where it should be.";
  const message = `${why} Nothing was removed. Check ${r.path} and run git worktree list in ${r.source} before trying `
    + `again; to start over, run git worktree remove --force "${r.path}" and git branch -D ${r.branch}.`;
  return { ...r, status: "uncertain", message, found, retry: false, ...(detail ? { detail } : {}) };
}
