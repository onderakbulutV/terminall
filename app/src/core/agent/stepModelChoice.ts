// The models an agent's steps may run with: the ones each CLI lists now (the model catalog), or its own default.
import { CLI_DEFAULT, type ModelProvider, type ProviderModels } from "@shared/agentModels";
import type { StepModels } from "./protocol";

/** The models an agent may choose for its steps, by kind of worker, from the catalog's lists; null when it chooses none.
 *  A CLI that isn't installed is left out; one with no list offers only its default (an empty list). `saved` narrows
 *  each list to the ids saved for that worker: an empty saved list allows every listed model, and a saved id its CLI
 *  doesn't list now isn't offered. */
export function stepModels(on: boolean, lists: Partial<Record<ModelProvider, ProviderModels>>,
  saved: Partial<Record<ModelProvider, readonly string[]>> = {}): StepModels {
  if (!on) return null;
  const out: NonNullable<StepModels> = {};
  for (const list of Object.values(lists)) {
    if (!list || list.status === "unavailable") continue;
    const allowed = saved[list.provider] ?? [];
    out[list.provider] = list.models.filter((m) => !allowed.length || allowed.includes(m.id)).map((m) => ({ ...m }));
  }
  return out;
}

/** The effort a step runs at: `effort`, or "" when the model it runs with (its CLI's default for "") says it doesn't
 *  support it. Kept when the worker, the model or its efforts aren't known. */
export function effortFor(listed: StepModels, worker: string, model: string, effort: string): string {
  if (!effort || !listed) return effort;
  const models = listed[worker as ModelProvider] ?? [];
  const runs = models.find((m) => (model === CLI_DEFAULT ? m.isDefault : m.id === model));
  return runs?.efforts && !runs.efforts.includes(effort) ? "" : effort;
}
