import type { WorktreeRemoveCheck } from "@shared/worktree";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function removeWarning(check: Extract<WorktreeRemoveCheck, { ok: true }>, tabs: number, outside: string[]): string {
  const parts: string[] = [];
  if (check.changes) parts.push(`${plural(check.changes, "uncommitted change", "uncommitted changes")} will be lost.`);
  if (!check.merged) {
    parts.push(`Its branch ${check.branch} will be kept${check.unpushed
      ? `, with ${plural(check.unpushed, "commit", "commits")} that main and the remotes don't have` : ""}.`);
  } else {
    parts.push(check.own ? `Its branch ${check.branch} is merged into main, so it will be deleted too.`
      : `Its branch ${check.branch} has no commits of its own, so it will be deleted too.`);
  }
  if (tabs) parts.push(`${plural(tabs, "tab", "tabs")} working in it will close.`);
  if (outside.length) parts.push(`Still working in it outside terminALL: ${outside.join(", ")}.`);
  return parts.join(" ");
}
