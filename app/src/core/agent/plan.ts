// What a provider drafts from a request (tasks and questions), and the check that keeps only the usable part
// of it: whatever a model answers is untrusted text.
import type { ModelProvider } from "@shared/agentModels";
import { isObject, type Json } from "../json";
import { fold } from "./text";
import { isWorker, type Worker } from "./types";

export const MAX_TASKS = 12;

/** A provider's answer as it came back: not checked yet. */
export interface RawPlan {
  tasks: unknown;
  questions: unknown;
}

/** One task of a checked plan. */
export interface DraftTask {
  project: string;           // one of the open projects' names, or the name as the provider wrote it
  agent: Worker | "any";
  after: number;             // the position of an earlier task whose answer this one needs, or -1
  goal: string;
  changes: string[];
  constraints: string[];
  acceptance: string[];
  assumptions: string[];
  source: string;
}

export interface Plan {
  tasks: DraftTask[];
  questions: string[];       // what the provider couldn't decide
}

/** A request that couldn't be drafted; the message is safe to show (it never contains the key). `signIn`: because
 *  this agent's sign-in is needed; `limited`: because its plan is used up. */
export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(message: string, readonly signIn?: ModelProvider, readonly limited = false) {
    super(message);
  }
}

/** Who turns a request into tasks, and (for an agent's supervisor) answers in a given JSON schema. */
export interface Provider {
  readonly name: string;
  readonly label: string;
  plan(request: string, projectNames: string[]): Promise<RawPlan>;
  ask?(system: string, text: string, schema: Json): Promise<Json>;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Keeps what is usable from a provider's answer: strings only, a known project name or "", sizes capped. */
export function validate(plan: RawPlan, projectNames: string[]): Plan {
  const names = new Map(projectNames.map((n) => [fold(n), n]));
  const tasks: DraftTask[] = [];
  const kept = new Map<number, number>();     // the provider's position of a task -> its position here
  const given = Array.isArray(plan.tasks) ? plan.tasks.slice(0, MAX_TASKS) : [];
  given.forEach((t, i) => {
    if (!isObject(t) || !text(t.goal).trim()) return;
    // a step may only wait for an earlier task that was kept; anything else is no step at all
    const after = Number.isInteger(t.after) && (t.after as number) >= 0 && (t.after as number) < i
      ? kept.get(t.after as number) ?? -1 : -1;
    kept.set(i, tasks.length);
    tasks.push({
      agent: isWorker(t.agent) ? t.agent : "any", after,
      project: names.get(fold(text(t.project))) ?? text(t.project),
      goal: text(t.goal), changes: strings(t.changes), constraints: strings(t.constraints),
      acceptance: strings(t.acceptance), assumptions: strings(t.assumptions), source: text(t.source),
    });
  });
  const questions = Array.isArray(plan.questions) ? strings(plan.questions).slice(0, MAX_TASKS) : [];
  return { tasks, questions };
}
