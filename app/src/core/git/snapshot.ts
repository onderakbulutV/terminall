// A read-only picture of a worktree (HEAD, branch, a fingerprint of every uncommitted path), taken before and
// after a background run to tell what the run changed.
import { statSync } from "node:fs";
import { join } from "node:path";
import { parsePorcelain } from "./porcelain";
import { readGit, type Git } from "./run";

export const RUN_PATHS = 300; // uncommitted paths fingerprinted per snapshot (more: the snapshot says it is partial)

export interface Snapshot {
  top: string;                       // the worktree's root
  head: string;                      // "" before the first commit
  branch: string;                    // "" when HEAD is detached
  /** path -> "status:worktree content/staged content[:old path]" */
  dirty: Record<string, string>;
  partial: boolean;                  // some uncommitted paths were left out or couldn't be read exactly
}

/** The worktree around `root` as it stands; null when it isn't in a git worktree (or git can't read it). */
export function snapshot(root: string, git: Git = readGit): Snapshot | null {
  const shown = git(root, ["rev-parse", "--show-toplevel"]);
  if (!shown.ok || !shown.out.trim()) return null;
  const status = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  if (!status.ok) return null;
  const head = git(root, ["rev-parse", "-q", "--verify", "HEAD"]).out.trim();
  const branch = git(root, ["symbolic-ref", "-q", "--short", "HEAD"]).out.trim();
  const top = shown.out.trim();
  const all = parsePorcelain(status.out);
  const entries = all.slice(0, RUN_PATHS);
  const contents = worktreeContents(top, entries.map((e) => e.path), git);
  const staged = stagedContents(top, head, git);
  const dirty = Object.fromEntries(entries.map(({ xy, path, old }) =>
    [path, `${xy}:${contents.hashes.get(path) ?? "-"}/${staged?.get(path) ?? "-"}` + (old ? `:${old}` : "")]));
  return { top, head, branch, dirty, partial: all.length > RUN_PATHS || contents.partial || staged === null };
}

/** A fingerprint of each path's content in the worktree: git's blob id, or its size and modification time
 *  when git can't read it (then `partial`, since that is not exact). Missing files have none. */
function worktreeContents(top: string, paths: string[], git: Git): { hashes: Map<string, string>; partial: boolean } {
  const present = paths.filter((p) => isFile(join(top, p)));
  const hashes = new Map<string, string>();
  if (!present.length) return { hashes, partial: false };
  const r = git(top, ["hash-object", "--stdin-paths"], present.join("\n") + "\n");
  const ids = r.out.split(/\s+/).filter(Boolean);
  if (r.ok && ids.length === present.length) {
    present.forEach((p, i) => hashes.set(p, ids[i]));
    return { hashes, partial: false };
  }
  for (const p of present) {
    try {
      const st = statSync(join(top, p), { bigint: true });
      hashes.set(p, `stat-${st.size}-${st.mtimeNs}`);
    } catch {
      // gone since: no fingerprint
    }
  }
  return { hashes, partial: true };
}

/** The staged content (blob id) of every path whose staged version differs from HEAD (every staged path before
 *  the first commit); null when git couldn't tell. */
function stagedContents(top: string, head: string, git: Git): Map<string, string> | null {
  const found = new Map<string, string>();
  if (head) {
    const r = git(top, ["diff-index", "--cached", "-z", "--no-renames", head]);
    if (!r.ok) return null;
    const parts = r.out.split("\0");
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const fields = parts[i].split(/\s+/).filter(Boolean);
      if (fields.length >= 4 && parts[i + 1]) found.set(parts[i + 1], fields[3]);
    }
    return found;
  }
  const r = git(top, ["ls-files", "--stage", "-z"]);
  if (!r.ok) return null;
  for (const entry of r.out.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const fields = entry.slice(0, tab).split(/\s+/).filter(Boolean);
    const path = entry.slice(tab + 1);
    if (fields.length >= 2 && path) found.set(path, fields[1]);
  }
  return found;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
