// A task card's words, without the page: its buttons, what the exact text is, how its session or background run is
// getting on, and what a run changed. DOM-free, so it is tested in node.
import type { AgentCard, AgentRunChanges, AgentSubAgent } from "@shared/agent";

/** Why an approval button waits: approvals paused (`paused`, from the core), its own click still on its way, or a
 *  session change of its card being saved (`waits`). Once the pause lifts only those it alone held come back. */
export function approvalDisabled(b: { paused: boolean; clicked: boolean; waits: boolean }): boolean {
  return b.paused || b.clicked || b.waits;
}

/** The editable sections of a card: [key, label, one per line]. */
export const CARD_SECTIONS = [["goal", "Goal", false], ["changes", "Requested changes", true],
  ["constraints", "Constraints", true], ["acceptance", "Acceptance criteria", true]] as const;
export type SectionKey = (typeof CARD_SECTIONS)[number][0];

/** A section's value as its field shows it. */
export const sectionText = (card: AgentCard, key: SectionKey): string =>
  key === "goal" ? card.goal : card[key].join("\n");

/** The fields whose text differs from the card's, as agentEdit takes them (lists split by line). */
export function changedSections(card: AgentCard, edits: Partial<Record<SectionKey, string>>): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, , list] of CARD_SECTIONS) {
    const value = edits[key];
    if (value === undefined || value === sectionText(card, key)) continue;
    out[key] = list ? value.split("\n") : value;
  }
  return out;
}

/** The approve button: "Approve and send", "Approve again and run in the background"… */
export function approveLabel(card: AgentCard): string {
  const again = card.state !== "awaiting approval";
  if (card.background) return again ? "Approve again and run in the background" : "Approve and run in the background";
  return again ? "Approve again and send" : "Approve and send";
}

export const retryLabel = (card: AgentCard): string =>
  card.background ? "Retry (I checked the project)" : "Retry (I checked the session)";

/** What the exact text above the approval is, behind its ⓘ. */
export const promptLabel = (card: AgentCard): string => card.background
  ? "What the background run gets. It starts only after you approve."
  : "Typed into the session as one line, then submitted.";

/** An agent's step as its compact head names it: its sub-agent, else "Developer 1" from the slot id. */
export const slotName = (slot: string): string => slot.replace(/^./, (c) => c.toUpperCase()).replace("-", " ");

/** Whether an agent's step shows its note up front: it has no session, or didn't go through. */
export const stepNeedsYou = (card: AgentCard): boolean =>
  !card.target || ["needs input", "blocked", "failed", "delivery uncertain"].includes(card.state);

/** How a card's session is getting on: "working · Edit app.ts · 2 replies since it was sent". */
export function progressLine(card: AgentCard): string {
  const p = card.progress;
  if (!p) return "";
  return `${p.status}${p.doing ? " · " + p.doing : ""} · ${p.replies} repl${p.replies === 1 ? "y" : "ies"} since it was sent`;
}

/** How a background run is getting on. */
export function runStatus(card: AgentCard): string {
  const p = card.progress;
  if (card.stopping) return "Stopping… (waiting for its processes to end)";
  if (!p) return "";
  return (p.status === "delivered" ? "finished" : p.status) + (p.doing && card.running ? " · " + p.doing : "");
}

/** Why the run's folder stays reserved, or "". */
export function cleanupLine(card: AgentCard): string {
  if (card.cleanupUnverified) return "Cleanup unverified: terminALL couldn't list the processes it started, so this folder stays reserved while terminALL runs.";
  if (card.cleanupIncomplete) return "Cleanup incomplete: some of its processes are still running, so this folder stays reserved until they end.";
  return "";
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What a run changed, in lines for the card. */
export interface RunChangesText {
  problem: string;
  mixed: string[];
  notes: string[];
  commitsHead: string;
  commits: string[];
  filesHead: string;
  files: string[];
  none: boolean;
}

export function runChangesText(c: AgentRunChanges): RunChangesText {
  const empty = { mixed: [], notes: [], commitsHead: "", commits: [], filesHead: "", files: [], none: false };
  if (c.state !== "complete") return { ...empty, problem: (c.state === "incomplete" ? "Incomplete: " : "Unavailable: ") + c.reason };
  const notes = [c.ambiguous, c.partial ? "Not every uncommitted file could be compared exactly (too many of them, or git couldn't read them): the list may miss or add a file." : ""]
    .filter(Boolean);
  const commits = c.commits.map((x) => `${x.hash} ${x.subject}`).concat(c.moreCommits ? [`and ${c.moreCommits} more`] : []);
  const files = c.files.map((f) => {
    const where = f.committed && f.uncommitted ? "committed, then changed again" : f.committed ? "committed" : "uncommitted";
    return `${f.status} · ${f.old ? f.old + " → " : ""}${f.path} · ${where}`;
  }).concat(c.moreFiles ? [`and ${c.moreFiles} more`] : []);
  return {
    problem: "", mixed: c.mixed, notes, commits, files, none: !c.commits.length && !c.files.length,
    commitsHead: c.commits.length ? count(c.commits.length + c.moreCommits, "new commit") + (c.endBranch ? ` on ${c.endBranch}` : "") : "",
    filesHead: c.files.length ? count(c.files.length + c.moreFiles, "file") : "",
  };
}

/** One of a run's own sub-agents in a line: its task, the model and effort it runs with when known, how it stands, and
 *  how many steps it took. */
export function subAgentLine(s: Pick<AgentSubAgent, "task" | "model" | "effort" | "status" | "count">): string {
  const model = [s.model, s.effort && `${s.effort} effort`].filter(Boolean).join(", ");
  const state = s.status === "done" ? "finished" : s.status === "failed" ? "didn't finish" : "working";
  const steps = s.count ? ` · ${s.count} step${s.count === 1 ? "" : "s"}` : "";
  return `${s.task || "A sub-agent"}${model ? ` · ${model}` : ""} · ${state}${steps}`;
}
