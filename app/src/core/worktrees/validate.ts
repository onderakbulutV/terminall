// Checking a new branch name and destination folder before anything is written.
import { basename, dirname, join } from "node:path";
import { canonical, expandHome, inside, isDir, lexists, normPath } from "./paths";
import { branchExists, query, toplevel, worktreeList, type WorktreeEntry } from "./queries";
import { spawnGit, type Runner, type WorktreeDeps } from "./run";

export type FieldErrors = Partial<Record<"source" | "branch" | "destination", string>>;

export interface Validation {
  ok: boolean;
  errors: FieldErrors;
  destination: string;       // the destination's canonical path
}

const EXISTS = "Something already exists at this path. Choose a folder that doesn't exist yet.";
const FULL_PATH = "Enter the full path of the new folder.";

/** Checks a new `branch` and `destination` for the checkout at `source`. Writes nothing. */
export async function validate(source: string, branch: string, destination: string, deps: WorktreeDeps): Promise<Validation> {
  const run = deps.run ?? spawnGit;
  const name = (branch || "").trim();
  const src = source && isDir(source) ? await toplevel(run, source) : null;
  if (!src || src !== canonical(source)) {
    return { ok: false, errors: { source: "The checkout to start from is no longer a Git repository." }, destination: destination || "" };
  }
  const errors: FieldErrors = {};
  const branchError = await checkBranch(run, src, name);
  if (branchError) errors.branch = branchError;
  const dest = await checkDestination(run, src, (destination || "").trim(), deps.home);
  if (dest.error) errors.destination = dest.error;
  return { ok: !Object.keys(errors).length, errors, destination: dest.path };
}

/** Why `branch` can't be the new branch, or null when it can. */
async function checkBranch(run: Runner, source: string, branch: string): Promise<string | null> {
  if (!branch) return "Enter a name for the new branch.";
  if (branch.startsWith("-") || branch === "HEAD" || branch.includes("@{")) return "That isn't a valid branch name.";
  const r = await query(run, source, "check-ref-format", "--branch", branch);
  if (r.code !== 0 || r.out.trim() !== branch) {
    return "That isn't a valid branch name. Use letters, numbers, -, _, . and /, with no spaces.";
  }
  const exists = await branchExists(run, source, branch);
  if (exists === null) return "Couldn't check whether that branch already exists. Try again.";
  if (exists) return `A branch named ${branch} already exists. Choose a new name.`;
  return null;
}

/** Why `destination` can't hold the new checkout (or null), and its canonical path. */
async function checkDestination(run: Runner, source: string, destination: string, home: string): Promise<{ error: string | null; path: string }> {
  if (!destination) return { error: "Choose a folder for the new checkout.", path: "" };
  let path = expandHome(destination, home);
  if (!path.startsWith("/")) return { error: FULL_PATH, path };
  path = normPath(path);
  const parent = dirname(path), name = basename(path);
  if (!name) return { error: FULL_PATH, path };
  if (lexists(path)) return { error: EXISTS, path };
  if (!isDir(parent)) return { error: `The folder it would go in, ${parent}, doesn't exist.`, path };
  path = join(canonical(parent), name);
  if (lexists(path)) return { error: EXISTS, path };
  if (inside(path, source)) {
    return { error: "This folder is inside the checkout you're starting from. Choose a folder outside it.", path };
  }
  const listed = await worktreeList(run, source);
  if (!listed) return { error: "Couldn't read this repository's list of worktrees. Try again.", path };
  const clash = worktreeClash(path, listed);
  if (clash) return { error: clash, path };
  const other = await toplevel(run, canonical(parent));
  if (other) return { error: `This folder is inside another Git checkout (${other}). Choose a folder outside it.`, path };
  return { error: null, path };
}

/** Why `path` clashes with a worktree Git already knows, or null. */
function worktreeClash(path: string, listed: WorktreeEntry[]): string | null {
  for (const w of listed) {
    if (w.path === path) {
      return "Git still has a worktree registered at this path. Run git worktree prune in the repository, or choose another folder.";
    }
    if (inside(path, w.path)) return "This folder is inside another checkout of this repository. Choose a folder outside it.";
  }
  return null;
}
