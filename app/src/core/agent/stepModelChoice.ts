// The models an agent's steps may run with: the ones each CLI lists now (the model catalog), or its own default.
import type { ModelProvider, ProviderModels } from "@shared/agentModels";
import type { StepModels } from "./protocol";

/** The models an agent may choose for its steps, by kind of worker, from the catalog's lists; null when it chooses none.
 *  A CLI that isn't installed is left out; one with no list offers only its default (an empty list). */
export function stepModels(on: boolean, lists: Partial<Record<ModelProvider, ProviderModels>>): StepModels {
  if (!on) return null;
  const out: NonNullable<StepModels> = {};
  for (const list of Object.values(lists)) {
    if (list && list.status !== "unavailable") out[list.provider] = list.models.map((m) => ({ ...m }));
  }
  return out;
}
