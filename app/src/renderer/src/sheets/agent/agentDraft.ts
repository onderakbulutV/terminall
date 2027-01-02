// A new agent, from what you write: its draft, the checks before it starts, what the supervisor's reading of your
// text adds, and what agentsCreate gets. The core checks everything again. DOM-free, so it is tested in node.
import { AGENT_IDS, isPackaged } from "@shared/agents";
import type { AgentDescribed, AgentForm, AgentGithub, AgentMode, AgentProjectChoice } from "@shared/agent";
import type { ProviderModels } from "@shared/agentModels";
import { ALLY_KIND, slotName, type AgentKind } from "./agentKinds";
import { startApprovals } from "./agentModes";
import { isWorker, WORKERS, workerName, type Worker } from "./agentState";

/** The agent being written, with what you set yourself marked (so the supervisor's reading never overwrites it). */
export interface AgentDraft {
  kind: string;
  text: string;
  name: string;
  nameTouched: boolean;
  goal: string;
  criteria: string[];
  criteriaTouched: boolean;
  constraints: string[];
  project: string;
  projectTouched: boolean;
  agents: Worker[];
  mode: AgentMode;
  github: AgentGithub;
  rounds: string;
  roundsTouched: boolean;
  instructions: string;
  instructionsTouched: boolean;
  /** The text the supervisor read, or null when it hasn't. */
  preparedText: string | null;
}

export function freshDraft(kind: AgentKind | undefined, kindId = ALLY_KIND): AgentDraft {
  return {
    kind: kind?.id ?? kindId, text: "", name: "", nameTouched: false, goal: "", criteria: [...(kind?.criteria ?? [])],
    criteriaTouched: false, constraints: [], project: "", projectTouched: false, agents: WORKERS.map(([a]) => a), mode: "ask", github: "ask",
    rounds: String(kind?.rounds ?? 6), roundsTouched: false, instructions: kind?.prompt ?? "", instructionsTouched: false,
    preparedText: null,
  };
}

/** The draft after choosing another type: what you didn't set yourself follows the type. */
export function withKind(d: AgentDraft, to: AgentKind): AgentDraft {
  return { ...d, kind: to.id, criteria: d.criteriaTouched ? d.criteria : [...to.criteria],
    instructions: d.instructionsTouched ? d.instructions : to.prompt, rounds: d.roundsTouched ? d.rounds : String(to.rounds) };
}

export interface AgentPayload {
  kind: string;
  name: string;
  /** The name is only taken from your first words: the agent names itself in its first decision. */
  autoName: boolean;
  goal: string;
  criteria: string[];
  constraints: string[];
  projects: string[];
  agents: Worker[];
  mode: AgentMode;
  github: AgentGithub;
  rounds: number;
  instructions: string;
}

type KindNeeds = Pick<AgentKind, "label" | "slots" | "oneProject">;

/** The first thing a new agent still needs before it can start, said for you, or "". */
export function formProblem(p: Pick<AgentPayload, "name" | "goal" | "criteria" | "projects" | "agents" | "rounds">,
  kind: KindNeeds | null = null): string {
  const slotted = Boolean(kind?.slots.length);
  if (!p.name) return "Give the agent a name.";
  if (!p.goal) return slotted ? "Write what you want done." : "Write what the agent should do.";
  if (!p.criteria.length) return "Say when it is done: add at least one check.";
  if (!p.projects.length) return "Choose the project it works in.";
  if (kind?.oneProject && p.projects.length !== 1) return "Choose only one project: this agent works in one.";
  if (!slotted && !p.agents.length) return "Choose at least one worker.";
  if (p.rounds < 1 || p.rounds > 30) return "Steps go from 1 to 30.";
  return "";
}

export type DraftField = "name" | "text" | "checks" | "project" | "workers" | "steps" | "";

/** The field Start is waiting for, from what formProblem said. */
export function fieldFor(problem: string): DraftField {
  if (/name/i.test(problem)) return "name";
  if (/write what/i.test(problem)) return "text";
  if (/check/i.test(problem)) return "checks";
  if (/project/i.test(problem)) return "project";
  if (/worker/.test(problem)) return "workers";
  if (/Steps/.test(problem)) return "steps";
  return "";
}

/** The workers a new agent may use: the ones terminALL installs, and each other one where it is installed (or it is chosen
 *  already, so it can be taken off). `lists`: what each agent's CLI said of its models. */
export function workerChoices(lists: Partial<Record<Worker, Pick<ProviderModels, "status">>>, chosen: readonly Worker[]): [Worker, string][] {
  const own = AGENT_IDS.filter((a) => !isPackaged(a) && (chosen.includes(a) || (lists[a] && lists[a].status !== "unavailable")));
  return [...WORKERS, ...own.map((a): [Worker, string] => [a, workerName(a)])];
}

/** The result of the description `pending`, once the core has finished it (matched by its id only), else null. */
export function describeSettlement(pending: { id: string | null } | null,
  described: Record<string, AgentDescribed> | undefined): AgentDescribed | null {
  if (!pending?.id) return null;
  const r = described?.[pending.id];
  return r && r.done ? r : null;
}

const FILLER = new Set(["the", "a", "an", "to", "in", "of", "for", "on", "please", "i", "we", "want", "would", "like",
  "should", "that", "with", "and", "it", "its", "so", "can", "you", "my", "our", "have", "make", "let", "lets", "let's",
  "got", "get", "gets", "once", "after", "before", "when", "is", "are", "be"]);

/** What an agent is called until it names itself: the first few words you wrote that say something ("Mobile app retry
 *  429"). */
export function nameFrom(text: string): string {
  const first = text.split(/[.!?\n]/)[0].replace(/^\s*in\s+[\w.-]+\s*,\s*/i, "");
  const words = first.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [];
  const name = words.filter((w) => !FILLER.has(w.toLowerCase())).slice(0, 4).join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : "";
}

/** The open project your text names, when it names exactly one (its root), else "". */
export function projectIn(text: string, projects: Pick<AgentProjectChoice, "name" | "root">[]): string {
  const low = text.toLowerCase();
  const named = projects.filter((p) => {
    const n = p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\w-])${n}($|[^\\w-])`).test(low);
  });
  return named.length === 1 ? named[0].root : "";
}

/** The draft after the supervisor read your text: what you set yourself stays; a type with sub-agents keeps its
 *  checks and gets the new ones added, and your text stays its goal; limits are added. */
export function mergeDescribed(draft: AgentDraft, kind: Pick<AgentKind, "slots">, form: AgentForm): AgentDraft {
  const slotted = kind.slots.length > 0;
  const out = { ...draft };
  if (!draft.nameTouched && form.name) out.name = form.name;
  if (!slotted && form.goal) out.goal = form.goal;
  const base = slotted ? draft.criteria : [];
  out.criteria = [...base, ...form.criteria.filter((c) => !base.some((b) => b.toLowerCase() === c.toLowerCase()))];
  if (!out.criteria.length) out.criteria = [...draft.criteria];
  out.constraints = [...draft.constraints, ...form.constraints.filter((c) => !draft.constraints.includes(c))];
  if (!draft.projectTouched && form.projects.length === 1) out.project = form.projects[0];
  if (!slotted && form.agents.length) out.agents = form.agents.filter(isWorker);
  if (form.rounds && !draft.roundsTouched) out.rounds = String(form.rounds);
  return out;
}

/** What agentsCreate gets from a draft. The mode is only ever what you chose ("ask" unless you switched it). */
export function draftPayload(d: AgentDraft, kind: Pick<AgentKind, "id" | "slots" | "rounds">): AgentPayload {
  const slotted = kind.slots.length > 0;
  return {
    kind: kind.id, name: d.name.trim() || nameFrom(d.text) || "New agent", autoName: !d.name.trim(), goal: slotted ? d.text.trim() : (d.goal || d.text).trim(),
    criteria: d.criteria.map((c) => c.trim()).filter(Boolean), constraints: d.constraints.map((c) => c.trim()).filter(Boolean),
    projects: d.project ? [d.project] : [], agents: slotted ? [] : [...d.agents], mode: d.mode, github: d.mode === "ask" ? "ask" : d.github,
    rounds: Number.parseInt(d.rounds, 10) || kind.rounds, instructions: d.instructions.trim(),
  };
}

/** The one-line summary next to Start: “Name” (once you gave one) · in project · who · up to n steps · on its own branch
 *  ("" before any text). The agent names itself and that branch when it starts. */
export function draftSummary(d: AgentDraft, kind: AgentKind, projects: AgentProjectChoice[]): string {
  if (!d.text.trim()) return "";
  const project = projects.find((p) => p.root === d.project);
  const who = kind.id === ALLY_KIND ? "Ally decides how it is done" : kind.slots.length ? kind.slots.map(slotName).join(", ")
    : d.agents.map(workerName).join(" or ") || "no workers yet";
  return [d.name.trim() && `“${d.name.trim()}”`, project ? `in ${project.name}` : "", who, `up to ${d.rounds} steps`, kind.oneBranch && kind.id !== ALLY_KIND && "on its own branch"]
    .filter(Boolean).join(" · ");
}

/** Who reads what starting sends; or what an agent needs before one can start (warn). */
export function startPrivacy(supervisor: string, mode: AgentMode): { text: string; warn: boolean } {
  if (!supervisor) {
    return { text: "Ally needs a model to think with: in Settings › Ally, choose a coding agent with your plan.",
      warn: true };
  }
  return { warn: false, text: `Ally plans the steps and reads their answers with ${supervisor}, which also gets the project's notes. `
    + startApprovals(mode) };
}
