// One file's diff, and which paths git ignores.
import { readGit, runGit } from "./run";

/** How a file's diff is produced: uncommitted, untracked, its last commit, or no diff at all. */
export type ChangeKind = "dirty" | "untracked" | "committed" | "none";

/** The unified diff of `rel` in the repository at `root` ("" outside git or for "none"). */
export function fileDiff(root: string | null, rel: string, kind: ChangeKind): string {
  if (!root || kind === "none") return "";
  if (kind === "untracked") return runGit(root, "diff", "--no-color", "--no-index", "--", "/dev/null", rel);
  if (kind === "committed") {
    return runGit(root, "log", "-1", "-p", "--no-color", "-M", "--format=commit %h · %an · %ar%n    %s%n", "--", rel);
  }
  return runGit(root, "diff", "HEAD", "--no-color", "-M", "--", rel);
}

/** The paths among `rels` (relative to `root`) that git ignores. */
export function ignoredPaths(root: string, rels: string[]): Set<string> {
  if (!rels.length) return new Set();
  const { out } = readGit(root, ["check-ignore", "--stdin"], rels.join("\n"));
  return new Set(out.split("\n").map((ln) => ln.trim()).filter(Boolean));
}
