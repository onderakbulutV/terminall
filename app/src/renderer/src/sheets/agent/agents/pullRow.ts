// What an agent's pull request row says, without the DOM: a few short chips, each with its tone.
import { PULL_MAX_FIXES, type AgentPull } from "@shared/agent";

export type ChipTone = "ok" | "warn" | "err" | "muted";
export interface PullChip { label: string; tone: ChipTone; title?: string }

export function pullChips(p: AgentPull): PullChip[] {
  if (p.state === "merged") return [{ label: "Merged", tone: "ok" }];
  if (p.state === "closed") return [{ label: "Closed", tone: "muted" }];
  const out: PullChip[] = [];
  if (p.draft) out.push({ label: "Draft", tone: "muted" });
  if (p.checks === "pending") out.push({ label: "Checks running", tone: "warn" });
  else if (p.checks === "passing") out.push({ label: "Checks passed", tone: "ok" });
  else if (p.checks === "failing") out.push({ label: "Checks failed", tone: "err", title: p.failing.join(", ") });
  if (p.mergeable === "no") out.push({ label: "Conflicts", tone: "err", title: p.blocked });
  if (p.review === "changes requested") out.push({ label: "Changes requested", tone: "err" });
  else if (p.review === "approved") out.push({ label: "Approved", tone: "ok" });
  else if (p.approvals > 0) out.push({ label: "Needs a review", tone: "warn", title: "Someone else has to approve it: you can't approve your own pull request." });
  if (p.head !== p.pushed) out.push({ label: "New commits", tone: "warn", title: "Its branch on GitHub has commits terminALL didn't push." });
  return out;
}

/** One line on what watching is doing ("" when it isn't watching and nothing is being fixed). */
export function watchLine(p: AgentPull, watching: boolean): string {
  const fixing: Record<string, string> = { checks: "The agent is fixing the failing checks", comments: "The agent is working on the review comments",
    conflicts: "The agent is resolving the conflicts" };
  const parts: string[] = [];
  if (p.fixing) parts.push(fixing[p.fixing] ?? "The agent is working on a fix");
  else if (p.fixReady) parts.push("A fix waits for you to push it");
  if (watching) parts.push(`watching, ${p.fixes} of ${PULL_MAX_FIXES} fixes pushed`);
  if (p.ignored) parts.push(`${p.ignored} review ${p.ignored === 1 ? "thread" : "threads"} by others not sent`);
  const line = parts.join(" · ");
  return line ? line[0].toUpperCase() + line.slice(1) : "";
}
