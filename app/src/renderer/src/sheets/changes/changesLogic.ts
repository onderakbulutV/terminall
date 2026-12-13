// The git changes view's rules, without the DOM: the order of its files, the words of its headings and help, and
// the colours of badges and diff lines.
import type { BadgeTone, ChangeRepo, ChangesView, DiffLineKind } from "@shared/changes";

/** The ids of every file in the order they are listed. */
export const fileIds = (view: ChangesView): string[] =>
  view.repos.flatMap((r) => r.folders.flatMap((f) => f.files.map((file) => file.id)));

/** The file `delta` places from `current` (staying at the ends); the first one when none is chosen. */
export function stepFile(ids: string[], current: string | null, delta: number): string | null {
  if (!ids.length) return null;
  const at = current === null ? -1 : ids.indexOf(current);
  if (at < 0) return ids[0];
  return ids[Math.max(0, Math.min(ids.length - 1, at + delta))];
}

/** "+3 −1"; null when the counts are unknown (or a binary file's "-"). */
export function countsText(adds: string | null, dels: string | null): string | null {
  return adds === null || adds === "-" ? null : `+${adds} −${dels ?? 0}`;
}

/** A repository's heading after its name: "2 uncommitted · 1 committed edits", "clean". */
export function repoState(repo: ChangeRepo): { text: string; dirty: boolean; committed: string } {
  return {
    text: repo.uncommitted ? `${repo.uncommitted} uncommitted` : "clean",
    dirty: repo.uncommitted > 0,
    committed: repo.committed ? ` · ${repo.committed} committed edits` : "",
  };
}

/** The keys the view takes, for the line under its title. */
export function changesHelp(full: boolean, all: boolean): string {
  return full ? "↑/↓ scroll · Enter/y/Esc: back to the list"
    : `↑/↓ file · Enter/y: full width · t: ${all ? "selected only" : "all repos"} · Esc/d: close`;
}

export const TONE_CLASS: Record<BadgeTone, string> = {
  warn: "text-warn", ok: "text-ok2", err: "text-err", blue: "text-blue", muted: "text-muted", faint: "text-faint",
};

export const DIFF_CLASS: Record<DiffLineKind, string> = {
  file: "text-bright font-semibold", meta: "text-faint", path: "text-muted", hunk: "text-blue", add: "text-ok2 bg-ok/10",
  del: "text-err bg-err/10", note: "text-faint", ctx: "text-text", plain: "text-text", src: "text-text",
};
