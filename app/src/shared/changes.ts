// The git changes view as the window gets it: the "changes" query lists changed files by repository and folder,
// and the "change" query shows one of them by the id the list gave it, so the window never names a path itself.

/** What each badge means: its glyph, its tone and its description. */
export const BADGES: Record<string, { glyph: string; tone: BadgeTone; meaning: string }> = {
  M: { glyph: "M", tone: "warn", meaning: "modified (uncommitted)" },
  A: { glyph: "A", tone: "ok", meaning: "added (staged)" },
  "??": { glyph: "+", tone: "ok", meaning: "new file (untracked)" },
  D: { glyph: "D", tone: "err", meaning: "deleted (uncommitted)" },
  R: { glyph: "R", tone: "blue", meaning: "renamed" },
  "✓": { glyph: "✓", tone: "muted", meaning: "committed — showing the last commit's change" },
  "·": { glyph: "·", tone: "faint", meaning: "not in a git repo — showing file contents" },
  "⊘": { glyph: "⊘", tone: "faint", meaning: "not tracked by git (ignored/excluded) — showing file contents" },
};

export type BadgeTone = "warn" | "ok" | "err" | "blue" | "muted" | "faint";

/** A badge's glyph, tone and meaning ("?" for one it doesn't know). */
export const badgeOf = (badge: string) => BADGES[badge] ?? { glyph: "?", tone: "muted" as BadgeTone, meaning: "" };

/** One file of the list. */
export interface ChangedFileRow {
  id: string;              // what the "change" query takes to show it
  badge: string;           // M A D R ?? ✓ · ⊘
  name: string;
  committed: boolean;      // an edit already committed (shown dimmer)
  adds: string | null;     // lines added ("-" for a binary file; null when unknown)
  dels: string | null;
  by: string;              // the session that edited it ("" when unknown)
}

export interface ChangeFolder {
  name: string;            // "src/app/", "./"
  files: ChangedFileRow[];
}

/** A repository's files, or the files outside git (name null). */
export interface ChangeRepo {
  name: string | null;
  uncommitted: number;
  committed: number;
  folders: ChangeFolder[];
}

export interface ChangesView {
  title: string;
  all: boolean;
  repos: ChangeRepo[];
  empty: string;           // why the list is empty ("" when it isn't)
}

export interface ChangesArgs {
  /** The selected row (null: none). */
  sid: string | null;
  /** Every open session's repositories instead of the selected row's. */
  all: boolean;
}

/** file (diff --git / commit), meta (index, mode…), path (+++/---), hunk (@@), add, del, note ("\ No newline…"),
 *  ctx (an unchanged line inside a hunk), plain (anything else), src (a line of a file shown without a diff). */
export type DiffLineKind = "file" | "meta" | "path" | "hunk" | "add" | "del" | "note" | "ctx" | "plain" | "src";

export interface DiffLine {
  kind: DiffLineKind;
  old: number | null;      // line number in the old file
  new: number | null;      // line number in the new file
  text: string;
}

/** One file: what changed (its diff), or its contents when it has no diff to show. */
export interface ChangeView {
  title: string;           // "M src/app.py  ·  ⎇ repo"
  name: string;
  path: string;            // the full path, with "~" for the home folder
  badge: string;
  adds: string | null;
  dels: string | null;
  by: string;
  old: string | null;      // the previous name of a renamed file
  note: string;
  lines: DiffLine[];
  more: number;            // lines left out after the last one shown
}
