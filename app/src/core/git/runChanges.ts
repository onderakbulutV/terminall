// What changed in a worktree between two snapshots: the commits HEAD gained and every file committed or
// changed uncommitted in between, each listed once.
import { readGit, type Git } from "./run";
import type { Snapshot } from "./snapshot";

export const RUN_COMMITS = 30; // commits listed per run
export const RUN_FILES = 200;  // files listed per run

export type RunFileStatus = "added" | "modified" | "deleted" | "renamed" | "copied" | "reverted";

export interface RunFile {
  path: string;
  status: RunFileStatus;
  old: string | null;        // the old path of a rename or copy
  committed: boolean;
  uncommitted: boolean;
}

export interface RunChanges {
  commits: { hash: string; subject: string }[];
  files: RunFile[];
  moreCommits: number;
  moreFiles: number;
  /** Why the commit comparison can't be read plainly (a branch switch, a reset or rebase); "" when it can. */
  ambiguous: string;
  partial: boolean;          // a snapshot left uncommitted paths out
  startBranch: string;
  endBranch: string;
  startHead: string;
  endHead: string;
}

const STATUS: Record<string, RunFileStatus> = { A: "added", M: "modified", D: "deleted", R: "renamed", C: "copied", T: "modified" };

/** What changed between the `start` and `end` snapshots of one worktree. */
export function runChanges(start: Snapshot, end: Snapshot, git: Git = readGit): RunChanges {
  const top = end.top;
  const a = start.head, b = end.head;
  const notes: string[] = [];
  if (start.branch !== end.branch) {
    notes.push(`The branch changed during the run (from ${start.branch || "a detached HEAD"} to ${end.branch || "a detached HEAD"}).`);
  }
  let commits: { hash: string; subject: string }[] = [];
  const files = new Map<string, RunFile>();
  if (b && a !== b) {
    if (a && !git(top, ["merge-base", "--is-ancestor", a, b]).ok) {
      notes.push("HEAD moved to a commit that doesn't contain the one it started at (a reset, rebase or branch switch): "
        + "the commits listed are those it ended on that the start didn't have.");
    }
    commits = newCommits(top, a, b, git);
    for (const f of committedFiles(top, a, b, git)) files.set(f.path, f);
  }
  addUncommitted(files, start.dirty, end.dirty);
  const listed = [...files.values()].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return {
    commits: commits.slice(0, RUN_COMMITS), moreCommits: Math.max(0, commits.length - RUN_COMMITS),
    files: listed.slice(0, RUN_FILES), moreFiles: Math.max(0, listed.length - RUN_FILES),
    ambiguous: notes.join(" "), partial: Boolean(start.partial || end.partial),
    startBranch: start.branch, endBranch: end.branch, startHead: start.head.slice(0, 12), endHead: end.head.slice(0, 12),
  };
}

/** Commits in `b` that `a` doesn't have (all of `b`'s history when the run made the first commit). */
function newCommits(top: string, a: string, b: string, git: Git): { hash: string; subject: string }[] {
  const r = git(top, ["log", "--format=%h%x1f%s%x1e", `-n${RUN_COMMITS + 1}`, a ? `${a}..${b}` : b]);
  if (!r.ok) return [];
  return r.out.split("\x1e").filter((rec) => rec.trim()).map((rec) => {
    const f = rec.replace(/^\n+|\n+$/g, "").split("\x1f");
    return { hash: f[0], subject: f.length > 1 ? f[1] : "" };
  });
}

/** The files the commits between `a` and `b` touched (every file of `b` when there was no commit before). */
function committedFiles(top: string, a: string, b: string, git: Git): RunFile[] {
  const files: RunFile[] = [];
  const add = (path: string, status: RunFileStatus, old: string | null) =>
    files.push({ path, status, old, committed: true, uncommitted: false });
  if (!a) {
    const r = git(top, ["ls-tree", "-r", "--name-only", "-z", b]);
    if (r.ok) for (const path of r.out.split("\0").filter(Boolean)) add(path, "added", null);
    return files;
  }
  const r = git(top, ["diff", "--name-status", "-z", "-M", a, b]);
  const parts = r.ok ? r.out.split("\0") : [];
  let i = 0;
  while (i < parts.length) {
    const code = parts[i];
    if (!code) {
      i += 1;
      continue;
    }
    let old: string | null = null, path: string;
    if ("RC".includes(code[0]) && i + 2 < parts.length) {
      [old, path] = [parts[i + 1], parts[i + 2]];
      i += 3;
    } else {
      path = i + 1 < parts.length ? parts[i + 1] : "";
      i += 2;
    }
    if (path) add(path, Object.hasOwn(STATUS, code[0]) ? STATUS[code[0]] : "modified", old);
  }
  return files;
}

/** Adds every path whose uncommitted state differs between the snapshots (unchanged ones weren't the run's). */
function addUncommitted(files: Map<string, RunFile>, before: Record<string, string>, after: Record<string, string>): void {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  for (const path of paths) {
    const now = own(after, path);
    if (own(before, path) === now) continue;
    let status: RunFileStatus, old: string | null;
    if (now !== undefined) {
      status = dirtyStatus(now);
      old = oldPath(now);
    } else if (files.has(path)) {
      continue;                       // it was committed: already listed
    } else {
      [status, old] = ["reverted", null];  // no longer modified, and not committed either
    }
    let entry = files.get(path);
    if (!entry) files.set(path, (entry = { path, status, old, committed: false, uncommitted: false }));
    entry.uncommitted = true;
    if (!entry.committed) [entry.status, entry.old] = [status, old];
  }
}

/** A record's own value for `key` (a file may be named "constructor"). */
function own(record: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The status a fingerprint's two letters stand for (the worktree's letter first). */
function dirtyStatus(sig: string): RunFileStatus {
  const xy = (sig || "  ").slice(0, 2);
  if (xy === "??") return "added";
  for (const ch of [xy[1], xy[0]]) if (Object.hasOwn(STATUS, ch)) return STATUS[ch];
  return "modified";
}

/** The old path at the end of a fingerprint ("xy:worktree/staged:old"), null when there is none. */
function oldPath(sig: string): string | null {
  const first = sig.indexOf(":");
  const second = sig.indexOf(":", first + 1);
  return first >= 0 && second >= 0 ? sig.slice(second + 1) : null;
}
