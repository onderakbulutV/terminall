// Which repositories the live sessions work in, and which session edited which file.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../claude/session";
import type { GitRoots } from "./root";

/** Folders a session touched this recently still count as its repositories (seconds). */
export const TOUCHED_DIRS_WINDOW = 48 * 3600;
/** Claude Code's own scratch files: never shown as edits. */
export const SCRATCH_PREFIXES: readonly string[] = ["/private/tmp/claude-", "/tmp/claude-"];

export interface RecentEdit {
  ts: number;
  path: string;
  tool: string;            // the editing tool, or "disk" for a change found on disk
  session: Session;
}

export interface EditOptions {
  /** Changes found on disk (scanMtimes over the live sessions' folders): path -> modification time. */
  disk?: Map<string, number>;
  limit?: number;
  includeClosed?: boolean;
  scratchPrefixes?: readonly string[];
}

/** Repository root -> the session working in it ("" when only its folder points there), from live sessions'
 *  folders, repositories one level below them and folders their tools touched recently. */
export function repoCandidates(sessions: Session[], roots: GitRoots, now: number,
  touchedWindow = TOUCHED_DIRS_WINDOW): Map<string, string> {
  const best = new Map<string, { ts: number; name: string }>();
  for (const s of sessions) {
    if (!s.live) continue;
    for (const [dir, ts] of candidateDirs(s, now - touchedWindow)) {
      const root = roots.rootOf(dir);
      const known = root ? best.get(root) : undefined;
      if (root && (!known || ts > known.ts)) best.set(root, { ts, name: ts > 0 ? s.name : "" });
    }
  }
  return new Map([...best].map(([root, { name }]) => [root, name]));
}

/** A session's folder (time 0), the repositories directly inside it (time 0) and folders it touched after `since`. */
function candidateDirs(s: Session, since: number): Map<string, number> {
  const dirs = new Map<string, number>();
  if (s.cwd && isDir(s.cwd)) {
    dirs.set(s.cwd, 0);
    for (const sub of reposInside(s.cwd)) if (!dirs.has(sub)) dirs.set(sub, 0);
  }
  for (const tr of s.transcripts) {
    for (const [dir, ts] of tr.dirs) {
      if (ts > since && ts > (dirs.get(dir) ?? -1)) dirs.set(dir, ts);
    }
  }
  return dirs;
}

/** Visible folders directly inside `dir` that are git repositories. */
function reposInside(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.name.startsWith(".") && isDir(join(dir, e.name)) && existsSync(join(dir, e.name, ".git")))
      .map((e) => join(dir, e.name));
  } catch {
    return [];
  }
}

/** Files edited recently, newest first: tool edits from transcripts, plus changes found on disk credited to the
 *  live session that worked in their folder. */
export function recentEdits(sessions: Session[], options: EditOptions = {}): RecentEdit[] {
  const { disk = new Map(), limit = 40, includeClosed = true, scratchPrefixes = SCRATCH_PREFIXES } = options;
  const rows = new Map<string, RecentEdit>();
  for (const s of sessions) {
    if (!includeClosed && !s.live) continue;
    for (const tr of s.transcripts) {
      for (const { ts, path, tool } of tr.edits) {
        if (scratchPrefixes.some((p) => path.startsWith(p))) continue;
        const prev = rows.get(path);
        if (!prev || prev.ts < ts) rows.set(path, { ts, path, tool, session: s });
      }
    }
  }
  const live = sessions.filter((s) => s.live && s.cwd).sort((a, b) => b.cwd.length - a.cwd.length);
  for (const [path, mtime] of disk) {
    const prev = rows.get(path);
    if (prev && prev.ts >= mtime - 5) continue;     // the tool edit explains it
    const owner = ownerOf(path, live);
    if (owner) rows.set(path, { ts: mtime, path, tool: prev && mtime - prev.ts < 5 ? prev.tool : "disk", session: owner });
  }
  return [...rows.values()].sort((a, b) => b.ts - a.ts).slice(0, limit);
}

/** The live session that touched the file's folder most specifically (the latest wins a tie), else the one
 *  whose folder holds it. `live` comes longest folder first. */
export function ownerOf(path: string, live: Session[]): Session | null {
  let best: Session | null = null;
  let bestLen = -1, bestTs = 0;
  for (const s of live) {
    for (const tr of s.transcripts) {
      for (const [dir, ts] of tr.dirs) {
        if (path.startsWith(dir + "/") && (dir.length > bestLen || (dir.length === bestLen && ts > bestTs))) {
          [best, bestLen, bestTs] = [s, dir.length, ts];
        }
      }
    }
  }
  return best ?? live.find((s) => path.startsWith(s.cwd.replace(/\/+$/, "") + "/")) ?? null;
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
