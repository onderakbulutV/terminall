// How an agent stands, without the page: whether an agent waits for you, where its
// current step goes in the dock, and the line about a step under way. The core decides and checks everything; this
// only sorts and words. DOM-free, so it is tested in node (the Python window's agentlog.js).
import type { AgentCard, AgentLane, AgentMission, AgentRunApproval } from "@shared/agent";

export type Worker = "claude" | "codex" | "grok";
/** The workers the forms always offer; Grok is offered besides them where its CLI is installed. */
export const WORKERS: [Worker, string][] = [["claude", "Claude Code"], ["codex", "Codex"]];
const NAMES: Record<Worker, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok" };
export const isWorker = (w: unknown): w is Worker => typeof w === "string" && Object.hasOwn(NAMES, w);
export const workerName = (w: string): string => (isWorker(w) ? NAMES[w] : w);

export const ASKING = "waiting for your answer";      // a card's background run asks to run a command or change a file
const APPROVE_STEP = "waiting for you to approve the step";
const NEEDS_YOU = "needs you";
const WAITING = "waiting for a plan to start over";

// A step waits for you while it is to approve, has no session, was blocked, failed or may not have arrived, and
// while its background run asks to be allowed something. Once it is on its way the dock shows one line about it.
const DECIDE = new Set(["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", ASKING]);

export type DockMode = "decide" | "working" | "";

/** Where an agent's current step goes in the dock: "decide" while it waits for you, "working" while it is on its
 *  way or with its session, "" when there is none. `auto`: the agent goes on by itself (autoGoesOn), so a step to
 *  approve or its run's request is about to be taken care of, not yours. */
export function dockMode(card: AgentCard | null, auto = false): DockMode {
  if (!card) return "";
  if (auto && (card.state === "awaiting approval" || (card.state === ASKING && card.running))) return "working";
  return DECIDE.has(card.state) || card.approvable || card.retry ? "decide" : "working";
}

/** Whether an agent that acts on its own (auto mode, or its plan approved) goes on by itself now: not paused or over,
 *  and not stopped for you. */
export function autoGoesOn(a: AgentMission): boolean {
  return a.auto && !a.paused && !a.over && !a.held.length && a.state !== APPROVE_STEP && a.state !== NEEDS_YOU;
}

/** Whether it waits for a used-up plan: it goes on by itself, and nothing about its step is yours to do. */
export const waitsForPlan = (a: Pick<AgentMission, "state" | "paused">): boolean => a.state === WAITING && !a.paused;

/** What the dock says over a request auto mode left for you, or "" when there is none. */
export function heldLine(a: Pick<AgentMission, "held">): string {
  if (!a.held.length) return "";
  const why = [...new Set(a.held.map((h) => h.why))].join("; ");
  return `Auto mode didn't allow this because ${why}. Allow or deny it yourself.`;
}

export interface Activity {
  text: string;
  doing: string;
  /** "ask" while its session asks something in its window. */
  tone: "" | "ask";
}

/** The dock's line about a step under way; `slotLabel` names the sub-agent that has it. */
export function activityFor(card: AgentCard, slotLabel = ""): Activity {
  const t = card.target;
  const worker = !t ? "its session" : card.background ? `${t.provider} in the background` : t.label;
  const who = slotLabel ? `${slotLabel} · ${worker}` : worker;
  const p = card.progress;
  if (card.state === "delivered" && p) {                // what its session does with the step
    const after: Record<string, [string, Activity["tone"]]> = {
      "input?": [`${who} is asking something in its window: answer it there, or with q on the dashboard.`, "ask"],
      closed: [`${who} has closed before the agent read its answer.`, "ask"],
      idle: [`${who} has answered. The agent is reading it.`, ""],
    };
    const said = after[p.status];
    if (said) return { text: said[0], doing: "", tone: said[1] };
  }
  const states: Record<string, string> = {
    "awaiting approval": `Auto mode is approving the step for ${who}…`,
    [ASKING]: `Auto mode is allowing what ${who} asks…`,
    sending: `Sending the step to ${who}…`,
    staged: `Typed into ${who}, submitting it…`,
    submitted: `Submitted to ${who}, checking that it arrived…`,
  };
  const text = card.stopping ? `Stopping ${who}…` : states[card.state] ?? `${who} is working on it`;
  return { text, doing: p?.doing ?? "", tone: "" };
}

/** The card of an agent's current step, or null. */
export function stepOf(a: AgentMission, cards: AgentCard[]): AgentCard | null {
  return a.card ? cards.find((c) => c.id === a.card) ?? null : null;
}

/** Whether one of its steps side by side asks you something: its run's request, unless auto mode is about to allow it. */
export function laneAsks(a: AgentMission, lane: AgentLane, card: AgentCard | null): boolean {
  return card?.state === ASKING && dockMode(card, autoGoesOn(a) && !lane.held.length) === "decide";
}

export interface LaneRequest {
  key: string;
  card: string;
  /** The step that asks. */
  label: string;
  approval: AgentRunApproval;
  /** Why auto mode left it for you ("" when it isn't on). */
  why: string;
}

/** What the steps side by side ask you: one at a time in the dock, the oldest first. `before`: the keys as they were
 *  shown last, so a new request waits behind the one you are reading. */
export function laneRequests(a: AgentMission, cards: AgentCard[], before: readonly string[] = []): LaneRequest[] {
  const now = (a.lanes?.lanes ?? []).flatMap((l) => {
    const card = cards.find((c) => c.id === l.card);
    if (!card || !laneAsks(a, l, card)) return [];
    return card.approvals.map((approval) => ({ key: `${card.id}:${approval.id}`, card: card.id, label: l.label, approval,
      why: l.held.find((h) => h.id === approval.id)?.why ?? "" })).filter((r) => r.why || !autoGoesOn(a));
  });
  const at = (r: LaneRequest) => (before.includes(r.key) ? before.indexOf(r.key) : before.length);
  return now.sort((x, y) => at(x) - at(y));
}

/** The dock's line about steps side by side while none of them asks you anything ("" once they have ended). */
export function lanesLine(a: AgentMission): string {
  if (!a.lanes) return "";
  const of = (states: AgentLane["state"][]) => a.lanes!.lanes.filter((l) => states.includes(l.state)).length;
  const going = of(["starting", "working", "settling"]);
  if (!going) return a.lanes.joining;
  return of(["starting"]) === going ? "Getting the steps ready…" : `${going} step${going === 1 ? "" : "s"} working`;
}

const anyLaneAsks = (a: AgentMission, cards: AgentCard[]): boolean =>
  (a.lanes?.lanes ?? []).some((l) => laneAsks(a, l, cards.find((c) => c.id === l.card) ?? null));

/** Whether an agent waits for you now (a step to approve, a question, its step waiting for you). */
export function needsYou(a: AgentMission, cards: AgentCard[]): boolean {
  if (a.paused || a.over || a.state === WAITING) return false;
  if (a.state === NEEDS_YOU || a.state === APPROVE_STEP) return true;
  return dockMode(stepOf(a, cards), autoGoesOn(a)) === "decide" || anyLaneAsks(a, cards);
}

/** How many agents need you now. */
export function waitingCount(agents: AgentMission[], cards: AgentCard[]): number {
  return agents.filter((a) => needsYou(a, cards)).length;
}

export type Tone = "attention" | "active" | "ok" | "error" | "idle";

const STATUS: Record<string, [string, Tone]> = {
  "planning the next step": ["Planning", "active"], "step under way": ["Working", "active"],
  [APPROVE_STEP]: ["Waiting for you", "attention"], [NEEDS_YOU]: ["Needs you", "attention"],
  [WAITING]: ["Waiting", "idle"],
  done: ["Done", "ok"], failed: ["Failed", "error"], stopped: ["Stopped", "idle"],
};

/** An agent's state as a short label and a tone for its dot. */
export function statusLabel(a: AgentMission): { label: string; tone: Tone } {
  if (a.paused && !a.over) return { label: "Paused", tone: "idle" };
  if (a.thinking) return { label: "Thinking", tone: "active" };
  const [label, tone] = STATUS[a.state] ?? [a.state, "idle"];
  return { label, tone };
}

export interface NavRow {
  name: string;
  tone: Tone;
  label: string;
  need: boolean;
  line: string;
}

/** A row of the agents list: its name, the dot's tone, a short state and the line under the name. */
export function navRow(a: AgentMission, cards: AgentCard[]): NavRow {
  const s = statusLabel(a);
  const need = needsYou(a, cards);
  const card = stepOf(a, cards);
  const label = !need ? s.label
    : (card && card.state === ASKING) || anyLaneAsks(a, cards) ? "Asks you"
      : a.state === APPROVE_STEP ? "To approve"
        : a.state === NEEDS_YOU ? s.label : "Check the step";
  return { name: a.name, tone: need ? "attention" : s.tone, label, need, line: a.note || a.goal || "" };
}

/** What the Agents tab shows: "new", "types" or an agent's id. A choice that still exists is kept; otherwise the
 *  first agent that needs you, else the first agent, else "new". `pending`: an agent just started, not listed yet. */
export function pickSelected(current: string | null, agents: AgentMission[], cards: AgentCard[], pending = ""): string {
  if (current === "new" || current === "types") return current;
  if (current && (current === pending || agents.some((a) => a.id === current))) return current;
  const waiting = agents.find((a) => needsYou(a, cards));
  return waiting ? waiting.id : agents.length ? agents[0].id : "new";
}

/** An agent's sub-agents in one line, with who has each: "Planner (Codex): docs-site-2 · Developer 1: not used yet". */
export function slotsLine(slots: { label: string; worker: string; session: string }[]): string {
  return slots.map((s) => `${s.label}${s.worker ? ` (${workerName(s.worker)})` : ""}: ${s.session || (s.worker ? "in the background" : "not used yet")}`).join(" · ");
}

/** Where a removed agent's work is that isn't committed in its project, in one line ("" when there is none). */
export function keptLine(kept: readonly string[] = []): string {
  if (!kept.length) return "";
  const more = kept.length - 1;
  return `Uncommitted work stays on ${kept[0]}${more ? ` and ${more} more ${more === 1 ? "branch" : "branches"}` : ""}`;
}
