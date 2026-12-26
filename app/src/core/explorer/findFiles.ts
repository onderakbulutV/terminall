import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FileRef } from "@shared/files";
import { rank } from "@shared/fuzzy";
import { placesOf, type Workspace } from "@shared/workspaces";
import { readGit, type Git } from "../git/run";
import { resolveIn } from "./workspaceFiles";

export const MAX_FOUND = 20;
const MAX_LISTED = 50_000;
const KEEP_SECONDS = 15;
const SKIPPED = new Set(["node_modules", "dist", "build", "target", "venv", "__pycache__"]);

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The files under a folder that isn't in git, without hidden folders and what tools install or build. */
function walk(root: string): string[] {
  const files: string[] = [];
  const folders = [""];
  for (let at = 0; at < folders.length && files.length < MAX_LISTED; at++) {
    try {
      for (const entry of readdirSync(join(root, folders[at]), { withFileTypes: true })) {
        const path = folders[at] ? `${folders[at]}/${entry.name}` : entry.name;
        if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED.has(entry.name)) folders.push(path);
        else if (entry.isFile()) files.push(path);
      }
    } catch {
      // a folder that can't be read has nothing to offer
    }
  }
  return files.slice(0, MAX_LISTED);
}

/** Finds files by name, or by path once the query has a "/", in the folders of the workspaces. */
export class FileFinder {
  private readonly lists = new Map<string, { at: number; files: string[] }>();

  constructor(private readonly git: Git = readGit, private readonly clock: () => number = () => Date.now() / 1000) {}

  /** `near`: the folder being worked in, whose files win a tie; a worktree is searched only while it is that folder. */
  find(workspaces: Workspace[], query: string, near = ""): FileRef[] {
    if (!query.trim()) return [];
    const roots = workspaces.flatMap((w) => placesOf(w).filter((root) => root === near || w.folders.includes(root))
      .map((root) => ({ workspace: w.id, root })));
    roots.sort((a, b) => Number(b.root === near) - Number(a.root === near));
    const refs = roots.flatMap((r) => this.list(r.root).map((path): FileRef => ({ ...r, path })));
    const byPath = query.includes("/");
    return rank(query, refs, (f) => (byPath ? f.path : nameOf(f.path)), () => [], MAX_FOUND * 2)
      .map((r) => r.item).filter((f) => isThere(workspaces, f)).slice(0, MAX_FOUND);
  }

  private list(root: string): string[] {
    const kept = this.lists.get(root);
    if (kept && this.clock() - kept.at < KEEP_SECONDS) return kept.files;
    const listed = this.git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    const files = listed.ok ? [...new Set(listed.out.split("\0").filter(Boolean))].slice(0, MAX_LISTED) : walk(root);
    this.lists.set(root, { at: this.clock(), files });
    return files;
  }
}

/** Git also lists files deleted since the last commit, and links that lead outside the workspace. */
function isThere(workspaces: Workspace[], ref: FileRef): boolean {
  const at = resolveIn(workspaces, ref);
  try {
    return at.ok && statSync(at.abs).isFile();
  } catch {
    return false;
  }
}
