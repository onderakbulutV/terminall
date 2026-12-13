// The Recently edited files and Recent commits panels, as plain rows (the Python viewmodel's files() and commits()).
import type { CommitRow, EditedFile, FilesPanel } from "@shared/dashboard";
import { shortPath } from "@shared/format";
import type { RepoCommit } from "../git/commits";
import { folderOf, nameOf } from "../git/paths";
import type { RecentEdit } from "../git/sessionRepos";

/** Rows shown at most; a selected session's are found among this many of everyone's. */
export const FILE_ROWS = 60;
export const FILE_POOL = 1000;

/** The file's folder from the session's folder: "." for the same one, the last three parts when deeper. */
export function editFolder(path: string, cwd: string, home: string): string {
  const folder = folderOf(path);
  if (folder === cwd.replace(/\/+$/, "")) return ".";
  const parts = shortPath(folder, home, cwd).split("/");
  return parts.length > 3 ? "…/" + parts.slice(-3).join("/") : parts.join("/");
}

function editedFile(e: RecentEdit, home: string): EditedFile {
  const s = e.session;
  return { ts: e.ts, path: e.path, name: nameOf(e.path), folder: editFolder(e.path, s.cwd, home), tool: e.tool,
    sid: s.sid, session: s.name, color: s.color };
}

/** Every session's edits (`all`), or only those of the selected session (`selected`, its name in the title).
 *  `edits` is newest first, FILE_POOL long. */
export function filesPanel(edits: RecentEdit[], all: boolean, selected: { sid: string; name: string } | null,
  home: string): FilesPanel {
  const chosen = all ? edits.slice(0, FILE_ROWS) : edits.filter((e) => e.session.sid === selected?.sid).slice(0, FILE_ROWS);
  const empty = chosen.length ? "" : all ? "no files edited in the last 24 hours" : "this session hasn't edited any files yet";
  return {
    title: all ? "Recently edited files · all" : `Recently edited files · only ${selected?.name ?? "selected"}`,
    all,
    rows: chosen.map((e) => editedFile(e, home)),
    empty,
  };
}

export function commitRow(c: RepoCommit): CommitRow {
  return { hash: c.hash, ts: c.ts, repo: c.repo, subject: c.subject, claude: c.claude, tags: c.tags,
    unpushed: c.unpushed, owner: c.owner };
}
