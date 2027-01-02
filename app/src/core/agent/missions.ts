// Agents: a goal the user defines once, worked towards round by round by a supervisor that gives tasks to Claude
// Code and Codex sessions and reads their reports (the supervisor runs it). This module holds only what an agent
// is, how it is checked when created, and how it is saved and restored. No UI code.
//
// Each step is an ordinary task card (owner = the agent's id), so it goes through the same approval and the same
// checks before typing as any other card. Nothing is typed before you approve a step, unless you created the agent
// to run on its own; even then it stays within its projects, its kinds of worker and its number of rounds, and it
// stops for you whenever a step is blocked, uncertain, interrupted or unanswered. It never retries on its own, and
// after a restart it comes back paused.
import { AGENT_GITHUB, type AgentGithub } from "@shared/agent";
import { isSignInProvider } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import { readSuggested, suggestedJson, type KeptSuggestion } from "./notes/suggestions";
import { arr, isObject, type Json } from "../json";
import type { MissionCodec } from "./inbox";
import { readPieces, piecesJson, restoredPiece, type Piece } from "./pieceState";
import { BRIEF, isEnvelope, type Envelope } from "./protocol";
import { rstrip, splitLines, strip } from "./runs/lines";
import { cpSlice, fold } from "./text";
import { AgentType, builtin, CUSTOM, fromJson as typeFromJson, isInt, isWorker, line, toJson as typeToJson, WORKERS, type Worker } from "./types";

// What an agent is doing
export const PLANNING = "planning the next step";      // the supervisor is (or is about to be) asked what to do next
export const STEP = "step under way";                  // its current step is being sent, or worked on by a worker
export const APPROVAL = "waiting for you to approve the step";
export const WAITING = "waiting for a plan to start over";   // every plan it could use is used up: it goes on by itself
export const NEEDS_YOU = "needs you";                  // a question, a blocked step, a turn with no answer, the round limit
export const DONE = "done";
export const FAILED = "failed";
export const STOPPED = "stopped";
export const ACTIVE: readonly string[] = [PLANNING, STEP, APPROVAL, WAITING];
export const OVER: readonly string[] = [DONE, FAILED, STOPPED];

export const ASK_EACH = "ask";         // every step waits for your approval (the default)
export const ON_ITS_OWN = "auto";      // steps are sent without asking, within the agent's limits
/** Its first building step waits for you with the plan; once you approve it, the agent goes on as in auto mode. A
 *  new plan asks again. The planner's own steps change nothing and go on their own. */
export const PLAN_FIRST = "plan";
export const MODES: readonly string[] = [ASK_EACH, PLAN_FIRST, ON_ITS_OWN];

export const MAX_NAME = 80, MAX_TEXT = 600, MAX_GOAL = 2000;
export const MAX_INSTRUCTIONS = 6000;
export const MAX_LIST = 12;
export const ROUNDS = 6, MAX_ROUNDS = 30;
export const MAX_MESSAGES = 200;       // envelopes kept in an agent's log
export const KEEP = 20;                // agents kept (the newest)

export interface Project {
  name: string;
  root: string;
}

/** The session a sub-agent's slot is bound to: {sid, name, root}. */
export type SlotBinding = Json & { sid: string };

/** A sub-agent's last background session: its next background step to the same worker in the same project continues
 *  it, for at most MAX_RESUMES steps in a row, so it doesn't gather its context again. */
export type Resume = Json & { session: string; agent: string; root: string; steps: number };

export const MAX_RESUMES = 4;

export interface MissionFields {
  id: string;
  name: string;
  autoName: boolean;                   // its name is only your first words: the supervisor names it in its next decision
  role: string;                        // who the supervisor is ("a careful release engineer")
  goal: string;
  criteria: string[];                  // success criteria: when the goal counts as reached
  constraints: string[];
  projects: Project[];                 // the projects it may give tasks in
  agents: string[];                    // "claude" / "codex" / "grok": the workers you chose (with sub-agents: their usual ones)
  mode: string;
  rounds: number;                      // rounds it may use before it asks you for more
  limit: number;                       // the current limit (grows by `rounds` when you allow more)
  state: string;
  note: string;
  round: number;                       // the last step's round (0 before the first)
  card: string;                        // the current step's card id
  reported: string;                    // the card whose answer was read already
  paused: boolean;
  messages: Envelope[];                // protocol envelopes, oldest first
  created: number;
  since: number;                       // when you last acted on it (created, replied, approved, changed its mode)
  finished: number;
  supervisor: string;                  // who supervised it last (a provider's label)
  kind: string;                        // the id of its agent type (types.ts)
  agentType: Json;                     // a copy of that type as it was when it started: all it reads
  slots: Record<string, SlotBinding>;  // slot id -> the session it is bound to
  resumes: Record<string, Resume>;     // slot id -> the background session its next background step continues
  plan: string;                        // the planner's latest answer, in full (capped)
  planRound: number;
  planCut: number;                     // characters of the plan's start that didn't fit
  planFile: string;                    // the whole plan in a file outside the project ("" when there is nowhere to)
  planApproved: number;                // the plan round you approved in "approve the plan" mode (-1: none yet)
  branch: string;                      // the branch every developer step works on ("" for none)
  instructions: string;                // the agent's own instructions ("You are …"), from the form
  signIn: ModelProvider | "";          // why it needs you is this agent's sign-in ("" for anything else)
  pieces: Piece[];                     // its steps that ran side by side, and where their work is (pieceState.ts)
  github: AgentGithub;                 // what it may do on GitHub by itself while it works on its own
  pull: Json;                          // its pull request once delivered (delivery/delivery.ts AgentPull; {} for none)
  suggested: KeptSuggestion[];         // the notes Ally suggests from its work (notes/suggestions.ts)
}

export type MissionInit = Pick<MissionFields, "id" | "name" | "role" | "goal"> & Partial<MissionFields>;

export class Mission implements MissionFields {
  id = "";
  name = "";
  autoName = false;
  role = "";
  goal = "";
  criteria: string[] = [];
  constraints: string[] = [];
  projects: Project[] = [];
  agents: string[] = [];
  mode = ASK_EACH;
  rounds = ROUNDS;
  limit = ROUNDS;
  state = PLANNING;
  note = "";
  round = 0;
  card = "";
  reported = "";
  paused = false;
  messages: Envelope[] = [];
  created = 0;
  since = 0;
  finished = 0;
  supervisor = "";
  kind = CUSTOM;
  agentType: Json = {};
  slots: Record<string, SlotBinding> = {};
  resumes: Record<string, Resume> = {};
  plan = "";
  planRound = 0;
  planCut = 0;
  planFile = "";
  planApproved = -1;
  branch = "";
  instructions = "";
  signIn: ModelProvider | "" = "";
  pieces: Piece[] = [];
  github: AgentGithub = "ask";
  pull: Json = {};
  suggested: KeptSuggestion[] = [];
  #type: { source: Json; type: AgentType } | null = null;

  constructor(init: MissionInit) {
    Object.assign(this, init);
  }

  /** Its agent type, from the copy it keeps (the built-in one of its id, or a custom agent, if the copy can't be
   *  read). */
  type(): AgentType {
    if (this.#type && this.#type.source === this.agentType) return this.#type.type;
    const type = (Object.keys(this.agentType).length ? typeFromJson(this.agentType) : null) ?? builtin(this.kind)
      ?? builtin(CUSTOM)!;
    this.#type = { source: this.agentType, type };
    return type;
  }

  /** The worker that did a sub-agent's last step, whose session it still has ("" when it has none). */
  lastWorker(slotId: string): Worker | "" {
    const bound = Object.hasOwn(this.slots, slotId) ? this.slots[slotId] : null;
    const agent = bound ? bound.agent ?? this.type().sub(slotId)?.worker     // a binding saved before it named its worker
      : Object.hasOwn(this.resumes, slotId) ? this.resumes[slotId].agent : "";
    return isWorker(agent) ? agent : "";
  }

  /** Who takes a sub-agent's step when the supervisor doesn't say, of the `workers` that can take one: who has its
   *  session, else its type's usual worker, else any that can. */
  workerFor(slotId: string, workers: readonly string[]): string {
    const usual = this.type().sub(slotId)?.worker ?? "";
    return [this.lastWorker(slotId), usual].find((w) => w && workers.includes(w)) ?? workers[0] ?? usual;
  }

  /** What the supervisor is told the agent is (no folder paths: only project and session names). `workers`: who can take
   *  a step now. */
  definition(workers: readonly string[] = this.agents): Json {
    const t = this.type();
    const d: Json = {
      name: this.autoName ? TO_NAME : this.name, type: t.name, role: this.role, goal: this.goal, success_criteria: this.criteria,
      constraints: this.constraints, projects: this.projects.map((p) => p.name), workers: [...workers],
      round: this.round, max_rounds: this.limit,
    };
    if (t.subAgents.length) {
      d.slots = t.members().map((s) => ({
        slot: s.id, worker: this.workerFor(s.id, workers), does: s.instructions || s.label, told_not_to_change_files: s.readOnly,
        keeps_plan: s.keepsPlan, session: this.sessionOf(s.id) || "none yet",
      }));
    }
    if (this.branch) d.branch = this.branch;
    else if (t.oneBranch) d.branch = TO_NAME;                // the supervisor names it in its next decision
    if (this.github !== "ask") {
      d.may = `push ${this.branch || "its branch"} to origin and open its pull request${this.github === "merge" ? ", and merge that pull request" : ""}, when the goal asks for it`;
    }
    if (this.planCut) {
      d.plan_cut = `The plan's first ${this.planCut} characters didn't fit: the plan you get starts after ` +
        "them. Ask the planner for a shorter plan if what is missing matters; until a plan fits, " +
        "every step waits for the developer's approval.";
    }
    return d;
  }

  /** The name of the session a slot is bound to ("" when none is). */
  sessionOf(slotId: string): string {
    const bound = Object.hasOwn(this.slots, slotId) ? this.slots[slotId] : null;
    return bound && typeof bound.name === "string" ? bound.name : "";
  }

  /** Whether it acts on its own now: in auto mode, or once you approved its current plan. */
  autoNow(): boolean {
    return this.mode === ON_ITS_OWN || (this.mode === PLAN_FIRST && this.planApproved === this.planRound);
  }

  /** Whether a step of this slot goes on without you: also the planner's, before its plan is approved. */
  autoFor(slot: string): boolean {
    return this.autoNow() || (this.mode === PLAN_FIRST && Boolean(slot) && this.type().sub(slot)?.keepsPlan === true);
  }

  /** In "approve the plan" mode, whether its current plan still waits for you. */
  planPending(): boolean {
    return this.mode === PLAN_FIRST && this.planApproved !== this.planRound;
  }

  /** Whether it sent steps and none of them was to change files: a question that was only looked into. */
  onlyRead(): boolean {
    const t = this.type();
    // old messages are dropped after a while; a sub-agent's session stays known
    const sent = [...this.messages.filter((x) => x.type === BRIEF).map((x) => String(x.body.slot ?? "")), ...Object.keys(this.slots), ...Object.keys(this.resumes)];
    return sent.length > 0 && !sent.some((id) => t.changes(id));
  }

  projectNames(): string[] {
    return this.projects.map((p) => p.name);
  }

  rootOf(name: string): string {
    return this.projects.find((p) => fold(p.name) === fold(name))?.root ?? "";
  }

  add(message: Envelope): void {
    this.messages.push(message);
    this.messages = this.messages.slice(-MAX_MESSAGES);
  }

  /** `signIn`: the agent whose sign-in this state waits for; any other change clears it. */
  set(state: string, note = "", signIn: ModelProvider | "" = ""): void {
    this.state = state;
    this.note = note;
    this.signIn = signIn;
  }
}

/** The ids new agents get ("agent-1", "agent-2", …), after those of the agents restored at start. */
export class MissionIds {
  private n = 1;

  next(): string {
    return `agent-${this.n++}`;
  }

  /** New agents get ids after the restored ones. */
  bumpPast(missions: Mission[]): void {
    let top = 0;
    for (const m of missions) {
      const tail = m.id.slice(m.id.lastIndexOf("-") + 1);
      if (/^[0-9]+$/.test(tail)) top = Math.max(top, Number(tail));
    }
    this.n = Math.max(top + 1, this.n);
  }
}

/** The non-empty lines of a text or a list, each on one line, at most MAX_LIST of them. */
function lines(value: unknown): string[] {
  const items = typeof value === "string" ? splitLines(value) : Array.isArray(value) ? value : [];
  return items.map((x) => line(x, MAX_TEXT)).filter(Boolean).slice(0, MAX_LIST);
}

export const githubOf = (value: unknown): AgentGithub => AGENT_GITHUB.find((g) => g === value) ?? "ask";

/** What an agent's definition says while the supervisor hasn't named the agent or its branch yet. */
export const TO_NAME = "to name";

/** The branch an agent's work goes on when its supervisor didn't name one it may use: English, after its id. */
export const fallbackBranch = (id: string): string => `feature/agent-${(id.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-") || "work"}`;

export type NewMission = { mission: Mission; problem: "" } | { mission: null; problem: string };

const refuse = (problem: string): NewMission => ({ mission: null, problem });

/** An agent of `agentType` (a custom agent when null) from the page, checked: the agent, or what to fix. known:
 *  the open projects, root -> name; only those can be chosen. The agent keeps a copy of its type. */
export function newMission(data: unknown, known: ReadonlyMap<string, string>, now: number, ids: MissionIds,
  agentType: AgentType | null = null): NewMission {
  if (!isObject(data)) return refuse("The form didn't arrive — try again.");
  const kind = agentType ?? builtin(CUSTOM)!;
  const name = line(data.name, MAX_NAME);
  const goal = line(data.goal, MAX_GOAL);
  if (!name) return refuse("Give the agent a name.");
  if (!goal) return refuse("Write the agent's goal.");
  const given = lines(data.criteria);
  const criteria = given.length ? given : [...kind.checks];
  if (!criteria.length) return refuse("Write at least one success criterion: how the agent tells that the goal is reached.");
  const projects: Project[] = [];
  for (const root of arr(data.projects)) {
    if (typeof root === "string" && known.has(root) && !projects.some((p) => p.root === root)) {
      projects.push({ name: known.get(root)!, root });
    }
  }
  if (!projects.length) return refuse("Choose at least one open project for the agent to work in.");
  if (new Set(projects.map((p) => fold(p.name))).size < projects.length) {
    return refuse("Two of the chosen projects have the same name — choose only one of them.");
  }
  if (kind.oneProject && projects.length !== 1) return refuse("Choose only one project: this agent works in one.");
  const chosen = arr(data.agents);
  const agents: string[] = kind.subAgents.length ? kind.workers()     // its workers are its sub-agents'
    : WORKERS.filter((a) => chosen.includes(a));
  if (!agents.length) return refuse("Choose which workers the agent may use: Claude Code, Codex, Grok, or more than one.");
  const mode = MODES.includes(data.mode as string) ? (data.mode as string) : ASK_EACH;
  const asked = isInt(data.rounds) ? data.rounds : kind.maxSteps || ROUNDS;
  const rounds = Math.max(1, Math.min(MAX_ROUNDS, asked));
  const m = new Mission({
    id: ids.next(), name, role: line(data.role, MAX_TEXT), goal, criteria, constraints: lines(data.constraints),
    projects, agents, mode, rounds, limit: rounds, created: now, since: now, kind: kind.id, agentType: typeToJson(kind),
  });
  const own = typeof data.instructions === "string" ? strip(splitLines(data.instructions).map(rstrip).join("\n")) : "";
  m.instructions = cpSlice(own, 0, MAX_INSTRUCTIONS) || kind.instructions;
  m.autoName = data.autoName === true;
  m.github = githubOf(data.github);
  // every step that may change files works on one branch: the supervisor names it, in English, in its first decision
  return { mission: m, problem: "" };
}

// ---------------------------------------------------------------------------- saved with the task cards
type Kind = "str" | "int" | "float" | "bool" | "list" | "dict";

/** Every field as it is saved: its name on disk (Python's), its name here, and what it must be. */
const FIELDS: readonly [string, keyof MissionFields, Kind][] = [
  ["id", "id", "str"], ["name", "name", "str"], ["role", "role", "str"], ["goal", "goal", "str"],
  ["criteria", "criteria", "list"], ["constraints", "constraints", "list"], ["projects", "projects", "list"],
  ["agents", "agents", "list"], ["mode", "mode", "str"], ["rounds", "rounds", "int"], ["limit", "limit", "int"],
  ["state", "state", "str"], ["note", "note", "str"], ["round", "round", "int"], ["card", "card", "str"],
  ["reported", "reported", "str"], ["paused", "paused", "bool"], ["messages", "messages", "list"],
  ["created", "created", "float"], ["since", "since", "float"], ["finished", "finished", "float"], ["supervisor", "supervisor", "str"],
  ["kind", "kind", "str"], ["agent_type", "agentType", "dict"], ["slots", "slots", "dict"], ["resumes", "resumes", "dict"], ["plan", "plan", "str"],
  ["plan_file", "planFile", "str"], ["plan_approved", "planApproved", "int"], ["plan_round", "planRound", "int"], ["plan_cut", "planCut", "int"], ["branch", "branch", "str"],
  ["instructions", "instructions", "str"],
];

function fits(value: unknown, kind: Kind): boolean {
  switch (kind) {
    case "str": return typeof value === "string";
    case "int": return isInt(value);
    case "float": return typeof value === "number" && Number.isFinite(value);
    case "bool": return typeof value === "boolean";
    case "list": return Array.isArray(value);
    case "dict": return isObject(value);
  }
}

/** An agent as it is saved (Python's field names, in Python's order). */
export function toJson(m: Mission): Json {
  return { ...Object.fromEntries(FIELDS.map(([key, field]) => [key, m[field]])), ...(m.autoName ? { auto_name: true } : {}), ...(m.signIn ? { sign_in: m.signIn } : {}), ...(m.github !== "ask" ? { github: m.github } : {}),
    ...(m.pieces.length ? { pieces: piecesJson(m.pieces) } : {}), ...(Object.keys(m.pull).length ? { pull: m.pull } : {}),
    ...(m.suggested.length ? { suggested: suggestedJson(m.suggested) } : {}) };
}

/** An agent as it was saved, or null when the record is unusable. Unknown fields are ignored, and a field of the
 *  wrong kind gets its default. */
export function fromJson(d: unknown): Mission | null {
  if (!isObject(d) || typeof d.id !== "string" || typeof d.goal !== "string") return null;
  const defaults = new Mission({ id: d.id, name: "", role: "", goal: "" });
  const kw: Json = {};
  for (const [key, field, kind] of FIELDS) {
    const value = Object.hasOwn(d, key) ? d[key] : defaults[field];
    kw[field] = fits(value, kind) ? value : defaults[field];
  }
  const m = new Mission(kw as unknown as MissionInit);
  m.criteria = m.criteria.filter((x) => typeof x === "string");
  m.constraints = m.constraints.filter((x) => typeof x === "string");
  m.projects = m.projects.filter((p) => isObject(p) && typeof p.name === "string" && typeof p.root === "string");
  m.agents = m.agents.filter(isWorker);
  m.messages = m.messages.filter(isEnvelope).slice(-MAX_MESSAGES);
  m.slots = Object.fromEntries(Object.entries(m.slots)
    .filter(([, v]) => isObject(v) && typeof v.sid === "string")) as Record<string, SlotBinding>;
  if (!MODES.includes(m.mode)) m.mode = ASK_EACH;
  if (!m.since) m.since = m.created;               // saved before it was kept
  m.signIn = isSignInProvider(d.sign_in) ? d.sign_in : "";
  m.autoName = d.auto_name === true;
  m.github = githubOf(d.github);
  m.pieces = readPieces(d.pieces);
  m.pull = isObject(d.pull) ? d.pull : {};
  m.suggested = readSuggested(d.suggested);
  if (![...ACTIVE, ...OVER, NEEDS_YOU].includes(m.state)) m.state = NEEDS_YOU;
  return m;
}

/** What a saved agent becomes after a restart: one that was under way comes back paused, to be resumed by you;
 *  nothing it does continues because terminALL restarted. */
export function restored(m: Mission): Mission {
  m.pieces = m.pieces.map(restoredPiece);
  if (!OVER.includes(m.state)) {
    m.paused = true;
    if (!m.note.startsWith("terminALL restarted")) {
      m.note = "terminALL restarted while this agent was under way. Check its last step, then resume it.";
    }
  }
  return m;
}

/** How the inbox keeps agents beside the cards. ids: the ids new agents get, moved past the restored ones. */
export function missionCodec(ids: MissionIds): MissionCodec<Mission> {
  return { keep: KEEP, fromJson, toJson, restored, bumpIds: (missions) => ids.bumpPast(missions), cardsOf: (m) => [m.card, ...m.pieces.map((p) => p.card)] };
}
