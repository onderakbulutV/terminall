// What the window shows of the agents (Python's Agents.view()), in the shapes of shared/agent.ts. Reads only.
import type { AgentHelper } from "@shared/agent";
import { mergeProblem, pullOf } from "./delivery/delivery";
import type { AgentCriterion, AgentMessage, AgentMission } from "@shared/agent";
import { isObject } from "../json";
import type { AgentChat } from "./chat";
import { dayTime, hms } from "./clockText";
import { signInNeeded } from "@shared/agentAccounts";
import { cardSignIn } from "./chatView";
import { DELIVERED, IN_FLIGHT, type Card } from "./drafts";
import { lanesOf } from "./laneView";
import { roundUnderWay } from "./pieceState";
import { ACTIVE, DONE, OVER, PLANNING, STEP, type Mission } from "./missions";
import { BRIEF, DECISION, NOTE, REPORT, type Envelope } from "./protocol";
import type { AutoMode } from "./supervisorAuto";
import { AUTO_ALLOWED, PHASES } from "./supervisorSystem";

/** What the view reads of the agents besides the chat. */
export interface MissionViewSource {
  chat: AgentChat;
  auto: AutoMode;
  thinking: ReadonlyMap<string, number>;
  /** The read-only helpers of an agent's round (none when missing). */
  helpers?: (mid: string) => AgentHelper[];
}

/** Where an agent whose type keeps a plan stands, as an index into PHASES, from which sub-agents its steps went to (-1 for
 *  work that isn't planned): planning until the plan's sub-agent has answered, reviewing until another sub-agent gets a step, building and
 *  testing from then on, delivered once done. */
export function phase(m: Mission): number {
  const keeper = m.type().planKeeper();
  const from = keeper ? m.messages.findIndex((x) => x.type === BRIEF && x.body.slot === keeper.id) : -1;
  if (!keeper || (from < 0 && !m.planRound)) return -1;                       // not planned
  if (m.state === DONE) return 3;
  const slots = m.messages.slice(Math.max(0, from)).filter((x) => x.type === BRIEF || x.type === REPORT).map((x) => String(x.body.slot ?? ""));
  if (slots.some((sl) => sl && sl !== keeper.id)) return 2;
  return m.messages.some((x) => x.type === REPORT && x.body.slot === keeper.id) ? 1 : 0;
}

/** The supervisor's latest word on each success criterion. */
function criteriaMet(m: Mission): AgentCriterion[] {
  const last = [...m.messages].reverse().find((x) => x.type === DECISION && Array.isArray(x.body.criteria)
    && x.body.criteria.length);
  return last ? [...(last.body.criteria as AgentCriterion[])] : [];
}

function messageJson(x: Envelope): AgentMessage {
  return {
    key: `${x.at ?? 0}|${x.type}|${x.round}|${x.from}${typeof x.body.helper === "string" ? `|${x.body.helper}` : ""}${typeof x.body.step === "string" ? `|${x.body.step}` : ""}`, type: x.type, from: x.from, to: x.to, round: x.round,
    time: typeof x.at === "number" ? hms(x.at) : "", body: x.body, raw: JSON.stringify(x, null, 1),
  };
}

/** Every agent, newest first. */
export function missionsView(src: MissionViewSource): AgentMission[] {
  const { chat } = src;
  return chat.missions.map((m) => missionJson(src, m, m.card && m.reported !== m.card ? chat.find(m.card) : undefined));
}

function missionJson(src: MissionViewSource, m: Mission, card: Card | undefined): AgentMission {
  const { chat, auto, thinking } = src;
  const t = m.type();
  const underWay = roundUnderWay(m) || Boolean(card && (IN_FLIGHT.includes(card.state) || (card.state === DELIVERED && m.state === STEP)));
  return {
    id: m.id, name: m.name, role: m.role, goal: m.goal, criteria: m.criteria, constraints: m.constraints,
    projects: m.projects.map((p) => p.name), agents: m.agents, mode: m.mode as AgentMission["mode"], github: m.github,
    auto: m.autoNow(), planPending: m.planPending(), rounds: m.rounds,
    limit: m.limit, round: m.round, state: m.state, note: m.note, paused: m.paused, thinking: thinking.has(m.id),
    supervisor: m.supervisor, card: card ? card.id : "", held: auto.heldOf(m, card),
    created: m.created ? dayTime(m.created) : "",
    over: OVER.includes(m.state), active: ACTIVE.includes(m.state),
    canReply: m.state !== PLANNING && !underWay,
    steerable: Boolean(card && underWay && chat.runs.runs.has(card.id)),
    removable: !thinking.has(m.id) && !chat.cards.some((c) => c.owner === m.id
      && (IN_FLIGHT.includes(c.state) || chat.runs.runs.has(c.id))),
    criteriaMet: criteriaMet(m),
    helpers: src.helpers?.(m.id) ?? [], lanes: lanesOf(chat, auto, m),
    kind: m.kind, kindLabel: t.name, branch: m.branch, deliverable: false, pull: pullOf(m), pullBusy: false,
    pullMergeWhy: pullOf(m) ? mergeProblem(pullOf(m)!) : "",
    instructions: m.instructions || t.instructions,
    slots: t.members().map((sl) => ({ id: sl.id, label: sl.label, worker: m.lastWorker(sl.id), readOnly: sl.readOnly,
      keepsPlan: sl.keepsPlan, session: m.sessionOf(sl.id),
      spare: !t.subAgents.includes(sl) && !sl.id.endsWith("-1") && !m.lastWorker(sl.id) })),
    plan: m.plan ? { round: m.planRound, chars: [...m.plan].length, cut: m.planCut } : null,
    phases: phase(m) < 0 ? [] : [...PHASES],
    phase: phase(m),
    messages: shownMessages(m.messages).map(messageJson),
    signIn: m.signIn ? signInNeeded(m.signIn) : card ? cardSignIn(card) : null,
  };
}

/** Messages the page gets: the last 60 not counting what auto mode allowed, with those notes among them. Many of
 *  them (one per command it allows) would otherwise push the conversation itself out of what the page shows. */
export function shownMessages(messages: readonly Envelope[], last = 60): Envelope[] {
  const routine = (e: Envelope) => e.type === NOTE && isObject(e.body) && typeof e.body.text === "string"
    && e.body.text.startsWith(AUTO_ALLOWED);
  let kept = 0;
  let from = messages.length;
  while (from > 0 && kept < last) {
    from -= 1;
    if (!routine(messages[from])) kept += 1;
  }
  return messages.slice(from);
}
