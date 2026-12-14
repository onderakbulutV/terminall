// The Git panel's repositories: those in your workspaces' folders (a folder that is one, or the folders right inside
// it that are) and those your sessions work in, each with its branch and uncommitted changes. Each repository gets a
// lasting id; the window asks for a file's diff by that id and the file's path, and only a file the repository lists
// as changed is shown.
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { ChangeView } from "@shared/changes";
import { shortPath } from "@shared/format";
import type { GitRepoRow, GitReposView } from "@shared/git";
import { badgeFor, type ChangedFile } from "./changes";
import { changeView } from "./changesView";
import { repoInfo } from "./repoInfo";
import type { GitRoots } from "./root";
import { statusEntries, type StatusEntry } from "./status";

/** Changes a repository lists; the rest are counted. */
const FILES_SHOWN = 200;
/** Folders right inside a workspace folder looked at for repositories. */
const CHILDREN_LOOKED_AT = 200;
const SKIPPED = new Set(["node_modules", "Library", "Applications"]);

export interface PanelSources {
  /** Your workspaces' folders. */
  folders(): string[];
  /** The folders your sessions work in. */
  sessionFolders(): string[];
  git: GitRoots;
}

/** What reading a repository takes (real git by default; tests may swap it). */
export interface PanelReaders {
  info: typeof repoInfo;
  status: (root: string) => StatusEntry[];
}

export const REAL_READERS: PanelReaders = { info: repoInfo, status: (root) => statusEntries(root, FILES_SHOWN + 1000) };

export const repoId = (root: string): string => createHash("sha1").update(root).digest("hex").slice(0, 12);

const isRepo = (dir: string) => existsSync(join(dir, ".git"));

/** The repositories in a workspace folder: the folder itself, or the ones right inside it. */
export function reposIn(folder: string): string[] {
  if (isRepo(folder)) return [folder];
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !SKIPPED.has(d.name))
      .slice(0, CHILDREN_LOOKED_AT)
      .map((d) => join(folder, d.name))
      .filter(isRepo);
  } catch {
    return [];
  }
}

export class GitPanel {
  private readonly roots = new Map<string, { root: string; github: string | null }>();

  constructor(private readonly sources: PanelSources, private readonly read: PanelReaders = REAL_READERS) {}

  /** A listed repository's folder and its "owner/name" on GitHub, by its id; null when it isn't listed. */
  repo(id: string): { root: string; github: string | null } | null {
    return this.roots.get(String(id)) ?? null;
  }

  /** The repositories, sorted by name, each with its branch and changes. */
  view(): GitReposView {
    const roots = new Set<string>();
    for (const folder of this.sources.folders()) for (const root of reposIn(folder)) roots.add(root);
    for (const dir of this.sources.sessionFolders()) {
      const root = this.sources.git.rootOf(dir);
      if (root) roots.add(root);
    }
    this.roots.clear();
    const repos = [...roots].map((root) => this.row(root));
    repos.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
    return { repos };
  }

  /** One changed file's diff (or its contents when it is new). */
  file(repo: string, path: string): ChangeView {
    const root = this.roots.get(String(repo))?.root;
    if (!root) throw new Error("That repository isn't in the Git panel any more.");
    const entry = this.read.status(root).find((e) => e.path === path);
    if (!entry) throw new Error("That file has no changes any more.");
    return changeView(changedFile(root, entry), this.sources.git.home);
  }

  private row(root: string): GitRepoRow {
    const id = repoId(root);
    const info = this.read.info(root);
    this.roots.set(id, { root, github: info.github });
    const entries = this.read.status(root);
    return {
      id, name: basename(root), root, path: shortPath(root, this.sources.git.home),
      branch: info.branch, upstream: info.upstream, ahead: info.ahead, behind: info.behind, github: info.github, origin: info.origin, fetched: info.fetched,
      files: entries.slice(0, FILES_SHOWN).map((e) => ({
        path: e.path, old: e.old, badge: badgeFor(e.xy), adds: e.adds, dels: e.dels, ...stagedOf(e.xy),
      })),
      more: Math.max(0, entries.length - FILES_SHOWN),
    };
  }
}

/** Whether a change is staged, not staged, or both ("MM"), from its two status letters. */
export function stagedOf(xy: string): { staged: boolean; unstaged: boolean } {
  if (xy === "??") return { staged: false, unstaged: true };
  return { staged: xy[0] !== " " && xy[0] !== "?", unstaged: xy[1] !== " " };
}

function changedFile(root: string, e: StatusEntry): ChangedFile {
  return {
    root, rel: e.path, abs: join(root, e.path), badge: badgeFor(e.xy), kind: e.xy === "??" ? "untracked" : "dirty",
    adds: e.adds, dels: e.dels, by: "", old: e.old,
  };
}
