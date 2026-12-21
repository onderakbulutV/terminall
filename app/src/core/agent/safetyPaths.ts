// Paths as Python's os.path reads them, for the safety check: join, expanduser and realpath. Node's own versions
// differ where it matters here: path.join folds "a/link/.." away before the link is followed, and fs.realpath
// fails on a file that doesn't exist yet (a file a run is about to create).
import { execFileSync } from "node:child_process";
import { lstatSync, readlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";

/** What the safety check needs to know about paths: the home folder and how to resolve links. */
export interface PathEnv {
  home: string;
  realpath: (path: string) => string;
  /** The folders of every worktree of the repository `root` is in (real paths), or [] when it is in none. */
  worktrees?: (root: string) => string[];
  /** The temporary folders a run may delete inside (real paths), and $TMPDIR among them. */
  temps?: string[];
  temp?: string;
}

/** Reads symbolic links, injected so tests can stand in for the file system. */
export interface LinkReader {
  isLink: (path: string) => boolean;
  readlink: (path: string) => string;
}

export const nodeLinks: LinkReader = {
  isLink: (path) => {
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  },
  readlink: (path) => readlinkSync(path),
};

/** Python's os.path.join for two parts: an absolute second part replaces the first. */
export function join(a: string, b: string): string {
  if (b.startsWith("/") || !a) return b;
  return a.endsWith("/") ? a + b : `${a}/${b}`;
}

/** The folder part of a path and its last name (Python's os.path.split). */
function split(path: string): [string, string] {
  const i = path.lastIndexOf("/") + 1;
  const head = path.slice(0, i);
  return [head && head !== "/".repeat(head.length) ? head.replace(/\/+$/, "") : head, path.slice(i)];
}

/** A path with "~" (or "~/…") replaced by the home folder. Another user's "~name/…" can't be looked up here: it is
 *  read as that user's folder next to this home (/Users/name), so it never counts as a path inside the project. */
export function expandUser(path: string, home: string): string {
  if (!path.startsWith("~")) return path;
  const slash = path.indexOf("/", 1);
  const end = slash < 0 ? path.length : slash;
  const base = home.replace(/\/+$/, "");
  const userHome = end === 1 ? base : `${base.slice(0, base.lastIndexOf("/"))}/${path.slice(1, end)}`;
  return userHome + path.slice(end) || "/";
}

/** Python's os.path.realpath (not strict) for an absolute path: every link it passes through is followed, and
 *  what doesn't exist is kept as written. */
export function realpath(path: string, links: LinkReader = nodeLinks): string {
  return normalize(joinReal("", path, links, new Map())[0]);
}

/** Follows `rest` from `path` (Python's posixpath._joinrealpath); false when a link loops. */
function joinReal(path: string, rest: string, links: LinkReader, seen: Map<string, string | null>): [string, boolean] {
  if (rest.startsWith("/")) {
    rest = rest.slice(1);
    path = "/";
  }
  while (rest) {
    const slash = rest.indexOf("/");
    const name = slash < 0 ? rest : rest.slice(0, slash);
    rest = slash < 0 ? "" : rest.slice(slash + 1);
    if (!name || name === ".") continue;
    if (name === "..") {
      if (path) {
        const [head, tail] = split(path);
        path = tail === ".." ? join(join(head, ".."), "..") : head;
      } else {
        path = "..";
      }
      continue;
    }
    const next = join(path, name);
    if (!links.isLink(next)) {
      path = next;
      continue;
    }
    if (seen.has(next)) {
      const known = seen.get(next);
      if (known !== null && known !== undefined) {
        path = known;
        continue;
      }
      return [join(next, rest), false];          // a link that loops: kept as it is
    }
    seen.set(next, null);
    let target: string;
    try {
      target = links.readlink(next);
    } catch {
      path = next;                               // it changed meanwhile: read as a plain name
      continue;
    }
    const [resolved, ok] = joinReal(path, target, links, seen);
    if (!ok) return [join(resolved, rest), false];
    path = resolved;
    seen.set(next, path);
  }
  return [path, true];
}

/** Python's os.path.normpath for an absolute path (realpath's abspath step). */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const name of path.split("/")) {
    if (!name || name === ".") continue;
    if (name === "..") parts.pop();
    else parts.push(name);
  }
  return "/" + parts.join("/");
}

/** The real path environment: this user's home and the file system's links. */
export function realPaths(home = homedir()): PathEnv {
  const temp = realpath(tmpdir());
  return { home, realpath: (path) => realpath(path), worktrees: gitWorktrees(), temp,
    temps: [...new Set([temp, realpath("/tmp"), realpath("/var/tmp")])] };
}

/** Asks git for a repository's worktrees, kept for a few seconds: a run asks one request after another. */
export function gitWorktrees(list = listWorktrees, now: () => number = Date.now, keepMs = 5000): (root: string) => string[] {
  const kept = new Map<string, [at: number, folders: string[]]>();
  return (root) => {
    const hit = kept.get(root);
    if (hit && now() - hit[0] < keepMs) return hit[1];
    const folders = list(root).map((f) => realpath(f));
    kept.set(root, [now(), folders]);
    return folders;
  };
}

/** The worktree folders `git worktree list --porcelain` names for `root` ([] when it isn't in a repository). */
function listWorktrees(root: string): string[] {
  try {
    const out = execFileSync("git", ["-C", root, "worktree", "list", "--porcelain"], { encoding: "utf8", timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice("worktree ".length));
  } catch {
    return [];
  }
}
