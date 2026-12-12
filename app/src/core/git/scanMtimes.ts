// Files changed on disk under a folder: how edits made through the shell are found.
import { readdirSync, statSync, type Dirent } from "node:fs";
import { join } from "node:path";

const SKIP_DIRS = new Set(["node_modules", "build", "Build", "DerivedData", "Pods", "dist", "target", "venv", ".venv",
  "__pycache__", "vendor", "Carthage", "out", "coverage", "tmp", "cache", "Cache"]);
const SKIP_DIR_ENDINGS = [".xcassets", ".app", ".xcarchive"];
const NOISE_EXT = [".log", ".db", ".db-journal", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".pyc", ".lock",
  ".tmp", ".swp", ".pid", ".sock"];

export interface ScanOptions {
  maxDepth?: number;
  maxEntries?: number;
}

/** Files under `root` modified at or after `since` (seconds): path -> modification time. Hidden files, build
 *  folders and noisy files (logs, databases…) are skipped, and the home folder itself is never scanned. */
export function scanMtimes(root: string, since: number, home: string, options: ScanOptions = {}): Map<string, number> {
  const { maxDepth = 6, maxEntries = 40000 } = options;
  const found = new Map<string, number>();
  if (!root || !isDir(root) || root.replace(/\/+$/, "") === home) return found;
  const stack: [string, number][] = [[root, 0]];
  let seen = 0;
  while (stack.length && seen < maxEntries) {
    const [dir, depth] = stack.pop()!;
    for (const e of entries(dir)) {
      seen += 1;
      if (e.name.startsWith(".")) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth && wantedDir(e.name)) stack.push([path, depth + 1]);
      } else if (e.isFile() && !NOISE_EXT.some((ext) => e.name.endsWith(ext))) {
        const mtime = mtimeOf(path);
        if (mtime !== null && mtime >= since) found.set(path, mtime);
      }
    }
  }
  return found;
}

function wantedDir(name: string): boolean {
  return !SKIP_DIRS.has(name) && !SKIP_DIR_ENDINGS.some((end) => name.endsWith(end));
}

function entries(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function mtimeOf(path: string): number | null {
  try {
    return statSync(path).mtimeMs / 1000;
  } catch {
    return null;
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
