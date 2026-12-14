// How a pull request reads in the Git panel and the Git tab. No DOM.
import type { ChecksState, MergeMethod, PullCheck, PullRow } from "@shared/github";

/** How long ago an ISO time was, in one short word ("now", "5m", "3h", "2d", "4w"). */
export function ago(iso: string | null, now: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return "";
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 60 * 24 * 14) return `${Math.floor(minutes / (60 * 24))}d`;
  return `${Math.floor(minutes / (60 * 24 * 7))}w`;
}

/** The checks' word and its colour class. */
export const CHECKS: Record<ChecksState | PullCheck["state"], { text: string; tone: string }> = {
  passing: { text: "checks passing", tone: "text-ok2" },
  failing: { text: "checks failing", tone: "text-err" },
  pending: { text: "checks running", tone: "text-warn" },
  none: { text: "no checks", tone: "text-faint" },
  skipped: { text: "skipped", tone: "text-faint" },
};

/** The pull request's second line: who opened it, its branch, its review and its checks. */
export function pullLine(p: PullRow, now: number): string {
  const since = (iso: string | null) => (ago(iso, now) === "now" ? "just now" : `${ago(iso, now)} ago`);
  const when = p.state === "merged" ? `merged ${since(p.merged)}` : `updated ${since(p.updated)}`;
  return [`#${p.number}`, p.author, when, p.draft ? "draft" : "", p.state === "open" ? p.review : ""].filter(Boolean).join(" · ");
}

/** Merged pull requests listed under the open ones. */
export const MERGED_SHOWN = 5;

/** Each way to merge: its choice in the list, and what it does in the question before merging. */
export const MERGE_WORDS: Record<MergeMethod, { option: string; does: string }> = {
  merge: { option: "Merge commit", does: "with a merge commit" },
  squash: { option: "Squash and merge", does: "as one squashed commit" },
  rebase: { option: "Rebase and merge", does: "with its commits rebased onto it" },
};

/** The question asked before merging: what goes where, and that it changes GitHub. */
export function mergeQuestion(p: Pick<PullRow, "number" | "title" | "base" | "head">, method: MergeMethod) {
  return {
    title: `Merge #${p.number} into ${p.base}?`,
    body: `“${p.title}” (${p.head}) goes into ${p.base} ${MERGE_WORDS[method].does}. This changes ${p.base} on GitHub.`,
    confirm: "Merge",
  };
}
