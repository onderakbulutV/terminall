// Path checks for a new checkout, written to behave like Python's os.path (missing paths are fine).
import { lstatSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, normalize, resolve } from "node:path";

/** The path with every symlink resolved; the parts that don't exist yet are kept as written. */
export function canonical(path: string): string {
  const full = resolve(path);
  try {
    return realpathSync(full);
  } catch {
    const parent = dirname(full);
    return parent === full ? full : join(canonical(parent), basename(full));
  }
}

/** Something (a file, folder or link, even a broken one) is at `path`. */
export function lexists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** `path` is `root` or inside it. */
export function inside(path: string, root: string): boolean {
  return path === root || path.startsWith(root.replace(/\/+$/, "") + "/");
}

/** "~" and "~/…" in the home folder. */
export function expandHome(path: string, home: string): string {
  return path === "~" || path.startsWith("~/") ? home + path.slice(1) : path;
}

/** "." and ".." folded away, with no slash at the end. */
export function normPath(path: string): string {
  const n = normalize(path);
  return n.length > 1 ? n.replace(/\/+$/, "") : n;
}
