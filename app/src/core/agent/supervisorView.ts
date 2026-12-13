// What the window shows of the agents (Python's Agents.view()), in the shapes of shared/agent.ts. Reads only.
import type { AgentCriterion, AgentMessage, AgentMission } from "@shared/agent";
import type { AgentChat } from "./chat";
import { dayTime, hms } from "./clockText";
import { DELIVERED, IN_FLIGHT, type Card } from "./drafts";
import { ACTIVE, DONE, OVER, PLANNING, STEP, type Mission } from "./missions";
import { BRIEF, DECISION, REPORT, type Envelope } from "./protocol";
import type { AutoMode } from "./supervisorAuto";
import { PHASES } from "./supervisorSystem";

/** What the view reads of the agents besides the chat. */
export interface MissionViewSource {
  chat: AgentChat;
  auto: AutoMode;
  thinking: ReadonlyMap<string, number>;
}

/** Where an agent whose type keeps a plan stands, as an index into PHASES, from which sub-agents its steps went to:
 *  planning until the plan's sub-agent has answered, reviewing until another sub-agent gets a step, building and
 *  testing from then on, delivered once done. */
export function phase(m: Mission): number {
  const keeper = m.type().planKeeper();
  if (m.state === DONE) return 3;
  if (!keeper) return -1;
  const slots = m.messages.filter((x) => x.type === BRIEF || x.type === REPORT).map((x) => String(x.body.slot ?? ""));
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
    key: `${x.at ?? 0}|${x.type}|${x.round}|${x.from}`, type: x.type, from: x.from, to: x.to, round: x.round,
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
  const underWay = Boolean(card && (IN_FLIGHT.includes(card.state) || (card.state === DELIVERED && m.state === STEP)));
  return {
    id: m.id, name: m.name, role: m.role, goal: m.goal, criteria: m.criteria, constraints: m.constraints,
    projects: m.projects.map((p) => p.name), agents: m.agents, mode: m.mode as AgentMission["mode"], rounds: m.rounds,
    limit: m.limit, round: m.round, state: m.state, note: m.note, paused: m.paused, thinking: thinking.has(m.id),
    supervisor: m.supervisor, card: card ? card.id : "", held: auto.heldOf(m, card),
    created: m.created ? dayTime(m.created) : "",
    over: OVER.includes(m.state), active: ACTIVE.includes(m.state),
    canReply: m.state !== PLANNING && !underWay,
    removable: !thinking.has(m.id) && !chat.cards.some((c) => c.owner === m.id
      && (IN_FLIGHT.includes(c.state) || chat.runs.runs.has(c.id))),
    criteriaMet: criteriaMet(m),
    kind: m.kind, kindLabel: t.name, branch: m.branch,
    instructions: m.instructions || t.instructions,
    slots: t.subAgents.map((sl) => ({ id: sl.id, label: sl.label, worker: sl.worker, readOnly: sl.readOnly,
      keepsPlan: sl.keepsPlan, session: m.sessionOf(sl.id) })),
    plan: m.plan ? { round: m.planRound, chars: [...m.plan].length, cut: m.planCut } : null,
    phases: t.planKeeper() ? [...PHASES] : [],
    phase: t.planKeeper() ? phase(m) : -1,
    messages: m.messages.slice(-60).map(messageJson),
  };
}
