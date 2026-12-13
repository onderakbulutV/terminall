// Agent types as the page uses them: shown from the core's view, copied, and saved back in the shape the core
// keeps them. DOM-free, so it is tested in node.
import type { AgentTypeView } from "@shared/agent";
import { workerName, type Worker } from "./agentState";

export interface KindSlot {
  id: string;
  label: string;
  worker: Worker;
  instructions: string;
  readOnly: boolean;
  keepsPlan: boolean;
}

/** An agent type as the page uses it. */
export interface AgentKind {
  id: string;
  label: string;
  about: string;
  prompt: string;
  slots: KindSlot[];
  criteria: string[];
  rounds: number;
  oneProject: boolean;
  oneBranch: boolean;
  builtin: boolean;
  sessions: Partial<Record<Worker, number>>;
  maxPrompt: number;
}

export function typeView(t: AgentTypeView, maxInstructions = 6000): AgentKind {
  const slots = t.sub_agents.map((s) => ({ id: s.id, label: s.label, worker: s.worker, instructions: s.instructions,
    readOnly: s.read_only, keepsPlan: s.keeps_plan }));
  return { id: t.id, label: t.name, about: t.description, prompt: t.instructions, slots, criteria: [...t.checks],
    rounds: t.max_steps, oneProject: t.one_project, oneBranch: t.one_branch, builtin: t.builtin, sessions: t.sessions,
    maxPrompt: maxInstructions };
}

/** How many sessions an agent type needs at most: "1 Codex and 2 Claude Code sessions", or "" for none. */
export function sessionsLine(sessions: Partial<Record<string, number>>): string {
  const entries = Object.entries(sessions).filter((e): e is [string, number] => typeof e[1] === "number");
  if (!entries.length) return "";
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  return entries.map(([w, n]) => `${n} ${workerName(w)}`).join(" and ") + ` session${total === 1 ? "" : "s"}`;
}

/** The type editor's fields. */
export interface TypeEditing {
  id: string;
  name: string;
  description: string;
  instructions: string;
  subs: Omit<KindSlot, "id">[];
  checks: string[];
  steps: string;
  oneProject: boolean;
  oneBranch: boolean;
}

export const blankType = (): TypeEditing => ({ id: "", name: "", description: "", instructions: "", subs: [], checks: [],
  steps: "6", oneProject: false, oneBranch: false });

/** The editor's fields for a type (a copy when `copy`: no id, "… (copy)", never built in). */
export function typeEditing(t: AgentKind, copy = false): TypeEditing {
  return { id: copy ? "" : t.id, name: copy ? `${t.label} (copy)` : t.label, description: t.about, instructions: t.prompt,
    subs: t.slots.map((s) => ({ ...s })), checks: [...t.criteria], steps: String(t.rounds), oneProject: t.oneProject,
    oneBranch: t.oneBranch };
}

/** What agentTypeSave gets from the editor. A copy of a built-in type gets no id (it becomes yours). */
export function typePayload(e: TypeEditing): Record<string, unknown> {
  return {
    id: e.id || "", name: e.name.trim(), description: e.description.trim(), instructions: e.instructions.trim(),
    sub_agents: e.subs.map((s) => ({ label: s.label.trim(), worker: s.worker, instructions: s.instructions.trim(),
      read_only: s.readOnly, keeps_plan: s.keepsPlan })),
    checks: e.checks.map((c) => c.trim()).filter(Boolean), max_steps: Number.parseInt(e.steps, 10) || 6,
    one_project: e.oneProject, one_branch: e.oneBranch,
  };
}

/** What a type works through, for its row in the list. */
export function typeLine(t: AgentKind): string {
  const through = t.slots.length
    ? "Works through " + t.slots.map((s) => `${s.label} (${workerName(s.worker)})`).join(", ") + " · needs at most "
      + sessionsLine(t.sessions)
    : "Any session of the workers you choose";
  return `${through} · up to ${t.rounds} steps`;
}
