// The git changes view as plain data (the Python viewmodel's changes() and change()): the file list by repository
// and folder, and one file's diff, or its contents when it has none.
import { badgeOf, type ChangedFileRow, type ChangeRepo, type ChangesView, type ChangeView } from "@shared/changes";
import { shortPath } from "@shared/format";
import { changedFileDiff, groupChanges, isUncommitted, type ChangedFile } from "./changes";
import { diffLines, fileLines } from "./diffLines";
import { nameOf } from "./paths";

function fileRow(f: ChangedFile, id: string): ChangedFileRow {
  return { id, badge: f.badge, name: nameOf(f.rel), committed: f.kind === "committed", adds: f.adds, dels: f.dels, by: f.by };
}

/** The list: repositories (most uncommitted first, files outside git last), their folders and files. `ids` gives
 *  each file the id the window opens it by. */
export function changesView(label: string, files: ChangedFile[], ids: Map<ChangedFile, string>, all: boolean,
  home: string): ChangesView {
  const repos = groupChanges(files, home).map(([root, folders]): ChangeRepo => {
    const repoFiles = folders.flatMap(([, fs]) => fs);
    const uncommitted = repoFiles.filter(isUncommitted).length;
    return {
      name: root ? nameOf(root) : null,
      uncommitted,
      committed: repoFiles.length - uncommitted,
      folders: folders.map(([folder, fs]) => ({ name: `${folder || "."}/`, files: fs.map((f) => fileRow(f, ids.get(f) ?? "")) })),
    };
  });
  const uncommitted = files.filter(isUncommitted).length;
  return {
    title: `Git changes · ${label} · ${uncommitted} uncommitted · ${files.length} files`,
    all,
    repos,
    empty: files.length ? "" : "No changed files in this scope  (t: all repos)",
  };
}

/** One file: its diff, or its contents when there is no diff to show. `raw` is its diff when already known. */
export function changeView(f: ChangedFile, home: string, raw?: string): ChangeView {
  const out: ChangeView = {
    title: `${badgeOf(f.badge).glyph} ${f.rel}` + (f.root ? `  ·  ⎇ ${nameOf(f.root)}` : ""),
    name: nameOf(f.rel), path: shortPath(f.abs, home), badge: f.badge, adds: f.adds, dels: f.dels, by: f.by,
    old: f.old, note: "", lines: [], more: 0,
  };
  const diff = f.kind === "none" ? "" : (raw ?? changedFileDiff(f));
  if (diff.trim()) {
    const { lines, more } = diffLines(diff);
    return { ...out, lines, more };
  }
  if (f.kind === "committed") out.note = "No change to this file found in recent commits — current contents:";
  else if (f.kind !== "none") return { ...out, note: "(no differences)" };
  const { lines, more, problem } = fileLines(f.abs);
  if (problem) out.note = (out.note ? out.note + " " : "") + `(${problem})`;
  return { ...out, more, lines: lines.map((text, i) => ({ kind: "src", old: null, new: i + 1, text })) };
}
