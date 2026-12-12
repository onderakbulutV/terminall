// What the diff view covers for the selected row: a label, the repositories to read and the edits to list.
import type { Session } from "../claude/session";
import type { ScopedEdit } from "./changes";
import { folderOf } from "./paths";
import type { GitRoots } from "./root";
import { repoCandidates, TOUCHED_DIRS_WINDOW, type RecentEdit } from "./sessionRepos";

export interface ChangeScope {
  label: string;
  roots: Set<string>;
  edits: ScopedEdit[];
}

const scoped = (e: RecentEdit): ScopedEdit => ({ ts: e.ts, path: e.path, tool: e.tool, by: e.session.name });

/** Every open session: the repositories they work in and all recent edits (recentEdits with a limit of 400). */
export function scopeForAll(sessions: Session[], edits: RecentEdit[], roots: GitRoots, now: number): ChangeScope {
  return { label: "all open sessions", roots: new Set(repoCandidates(sessions, roots, now).keys()), edits: edits.map(scoped) };
}

/** A plain terminal: the repository of its folder. */
export function scopeForTerminal(label: string, cwd: string, roots: GitRoots): ChangeScope {
  const root = cwd ? roots.rootOf(cwd) : null;
  return { label: `⌨ ${label}`, roots: new Set(root ? [root] : []), edits: [] };
}

/** One session: the repositories of its folder, the folders it touched recently and the files it edited. */
export function scopeForSession(session: Session, edits: RecentEdit[], roots: GitRoots, now: number,
  touchedWindow = TOUCHED_DIRS_WINDOW): ChangeScope {
  const dirs = new Set<string>(session.cwd ? [session.cwd] : []);
  for (const tr of session.transcripts) {
    for (const [dir, ts] of tr.dirs) if (ts > now - touchedWindow) dirs.add(dir);
  }
  const own = edits.filter((e) => e.session.sid === session.sid).map(scoped);
  for (const e of own) dirs.add(folderOf(e.path));
  const found = [...dirs].filter(Boolean).map((d) => roots.rootOf(d)).filter((r): r is string => Boolean(r));
  return { label: session.name, roots: new Set(found), edits: own };
}
