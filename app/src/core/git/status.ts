// Uncommitted changes in a repository, with lines added and removed per file.
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { parsePorcelain } from "./porcelain";
import { runGit } from "./run";

const COUNT_BYTES = 2_000_000; // an untracked file's lines are counted in this much of it

export interface StatusEntry {
  xy: string;
  path: string;            // relative to the repository root
  old: string | null;      // the old path of a rename or copy
  adds: string | null;     // lines added ("-" for a binary file), null when unknown
  dels: string | null;
}

/** Uncommitted changes in the repository at `root`, at most `limit` of them. */
export function statusEntries(root: string, limit = 300): StatusEntry[] {
  const out = runGit(root, "status", "--porcelain=v1", "-z", "--untracked-files=all");
  const entries: StatusEntry[] = parsePorcelain(out).slice(0, limit).map((e) => ({ ...e, adds: null, dels: null }));
  const counts = lineCounts(root);
  for (const e of entries) {
    const known = counts.get(e.path);
    if (known) [e.adds, e.dels] = known;
    else if (e.xy === "??") {
      const lines = countLines(join(root, e.path));
      if (lines !== null) [e.adds, e.dels] = [String(lines), "0"];
    }
  }
  return entries;
}

/** Lines added and removed per path against HEAD (renames under their new name). */
function lineCounts(root: string): Map<string, [string, string]> {
  const counts = new Map<string, [string, string]>();
  for (const ln of runGit(root, "diff", "HEAD", "--numstat", "-M").split("\n")) {
    const f = ln.split("\t");
    if (f.length >= 3) {
      const path = f[2].split(" => ").pop()!.replace(/\}+$/, "");
      counts.set(path, [f[0], f[1]]);
    }
  }
  return counts;
}

/** Newlines in the start of a file; null when it can't be read. */
function countLines(path: string): number | null {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const buf = Buffer.alloc(Math.min(fstatSync(fd).size, COUNT_BYTES));
    const read = readSync(fd, buf, 0, buf.length, 0);
    let n = 0;
    for (let i = buf.indexOf(0x0a); i >= 0 && i < read; i = buf.indexOf(0x0a, i + 1)) n += 1;
    return n;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}
