// Comparing folders the way the file system sees them (/tmp and /private/tmp are the same folder).
import { realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

/** The path with its symlinks resolved, as far as it exists (a missing folder keeps its own name). */
export function realPath(path: string): string {
  const full = resolve(path);
  try {
    return realpathSync(full);
  } catch {
    const parent = dirname(full);
    return parent === full ? full : resolve(realPath(parent), basename(full));
  }
}

/** Are both paths the same folder? An empty path is never the same as anything. */
export function sameDir(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || realPath(a) === realPath(b);
}
