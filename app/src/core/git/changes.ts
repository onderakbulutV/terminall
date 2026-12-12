// Which files changed, for the diff view: uncommitted changes in the selected row's repositories, plus the files
// its sessions edited recently (committed ones show their last commit's change).
import { existsSync } from "node:fs";
import { relative } from "node:path";
import { shortPath } from "@shared/format";
import { fileDiff, ignoredPaths, type ChangeKind } from "./diff";
import { folderOf, nameOf } from "./paths";
import type { GitRoots } from "./root";
import { SCRATCH_PREFIXES } from "./sessionRepos";
import { statusEntries } from "./status";

export interface ChangedFile {
  root: string | null;     // repository root, null when the file is outside git
  rel: string;             // path relative to root (absolute when outside git)
  abs: string;
  badge: string;           // M A D R ?? ✓ · ⊘
  kind: ChangeKind;
  adds: string | null;
  dels: string | null;
  by: string;              // the session that edited it
  old: string | null;      // the previous name of a renamed file
}

/** One edit to show: when, which file, with which tool, by which session (its name). */
export interface ScopedEdit {
  ts: number;
  path: string;
  tool: string;
  by: string;
}

/** [repository root ("" outside git), [folder, files][]] in display order. */
export type ChangeGroup = [string, [string, ChangedFile[]][]];

export const isUncommitted = (f: ChangedFile): boolean => f.kind === "dirty" || f.kind === "untracked";

/** The diff shown for a changed file ("" when it has none). */
export const changedFileDiff = (f: ChangedFile): string => fileDiff(f.root, f.rel, f.kind);

/** Porcelain status letters -> the single badge shown in the tree. */
export function badgeFor(xy: string): string {
  if (xy === "??") return "??";
  for (const ch of xy) if ("MADR".includes(ch)) return ch;
  return "M";
}

/** Uncommitted changes in `roots` first, then edited files that are already committed or outside git. */
export function collectChanges(roots: Iterable<string>, edits: ScopedEdit[], gitRoots: GitRoots,
  scratchPrefixes: readonly string[] = SCRATCH_PREFIXES): ChangedFile[] {
  const items: ChangedFile[] = [];
  const seen = new Set<string>();
  for (const root of [...roots].sort(byText)) {
    for (const e of statusEntries(root)) {
      const abs = `${root}/${e.path}`;
      seen.add(abs);
      const badge = badgeFor(e.xy);
      items.push({ root, rel: e.path, abs, badge, kind: badge === "??" ? "untracked" : "dirty",
        adds: e.adds, dels: e.dels, by: "", old: e.old });
    }
  }
  const editedBy = latestEditors(edits);
  for (const [path, who] of editedBy) {
    if (seen.has(path) || scratchPrefixes.some((p) => path.startsWith(p))) continue;
    const root = gitRoots.rootOf(folderOf(path));
    if (root && !existsSync(path)) continue;
    items.push({ root, rel: root ? relative(root, path) : path, abs: path, badge: root ? "✓" : "·",
      kind: root ? "committed" : "none", adds: null, dels: null, by: who, old: null });
    seen.add(path);
  }
  for (const it of items) it.by = editedBy.get(it.abs) ?? it.by;
  markIgnored(items);
  return items;
}

/** path -> the session that edited it last (in the order the files were first edited). */
function latestEditors(edits: ScopedEdit[]): Map<string, string> {
  const sorted = [...edits].sort((a, b) => a.ts - b.ts || byText(a.path, b.path) || byText(a.tool, b.tool) || byText(a.by, b.by));
  return new Map(sorted.map((e) => [e.path, e.by]));
}

/** Committed files that git ignores have no history: they show their contents instead. */
function markIgnored(items: ChangedFile[]): void {
  const byRoot = new Map<string, ChangedFile[]>();
  for (const it of items) {
    if (it.kind === "committed" && it.root) byRoot.set(it.root, [...(byRoot.get(it.root) ?? []), it]);
  }
  for (const [root, files] of byRoot) {
    const ignored = ignoredPaths(root, files.map((f) => f.rel));
    for (const f of files) {
      if (ignored.has(f.rel)) [f.badge, f.kind] = ["⊘", "none"];
    }
  }
}

/** Changed files grouped by repository and folder: repositories with the most uncommitted changes first, files
 *  outside git (root "") last, folders and files by name. */
export function groupChanges(files: ChangedFile[], home: string): ChangeGroup[] {
  const groups = new Map<string, ChangedFile[]>();
  for (const f of files) groups.set(f.root ?? "", [...(groups.get(f.root ?? "") ?? []), f]);
  const pending = (root: string) => groups.get(root)!.filter(isUncommitted).length;
  const order = [...groups.keys()].sort((a, b) =>
    Number(a === "") - Number(b === "") || pending(b) - pending(a) || byText(a, b));
  return order.map((root): ChangeGroup => {
    const folders = new Map<string, ChangedFile[]>();
    const sorted = [...groups.get(root)!].sort((x, y) =>
      byText(folderOf(x.rel), folderOf(y.rel)) || byText(nameOf(x.rel), nameOf(y.rel)));
    for (const f of sorted) {
      const folder = root ? folderOf(f.rel) : shortPath(folderOf(f.rel), home);
      folders.set(folder, [...(folders.get(folder) ?? []), f]);
    }
    return [root, [...folders]];
  });
}

/** Plain code-unit order, like Python's string comparison for the paths shown here. */
function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
