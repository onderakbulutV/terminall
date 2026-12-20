// The models each coding agent's CLI offers, as discovered from the CLI itself (no fixed lists).

/** The agents whose models are discovered. */
export const MODEL_PROVIDERS = ["claude", "codex", "grok"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/** One model as a CLI lists it. */
export interface AgentModel {
  /** What the CLI takes as its model argument. */
  id: string;
  label: string;
  /** The CLI's own default. */
  isDefault: boolean;
  /** The efforts it supports, when the CLI says. */
  efforts?: string[];
}

/** The model id that passes no model argument, so the CLI runs its own default. */
export const CLI_DEFAULT = "";
export const CLI_DEFAULT_LABEL = "CLI default";

/** ready: discovered within the last few minutes; stale: the last good list, as discovery failed since; default-only:
 *  never discovered, so only the CLI default is offered; unavailable: the CLI isn't installed. */
export type ModelListStatus = "ready" | "stale" | "default-only" | "unavailable";

export interface ProviderModels {
  provider: ModelProvider;
  status: ModelListStatus;
  /** The discovered models; [] when there is no list (the CLI default is always allowed besides these). */
  models: AgentModel[];
  /** When the list was discovered (seconds), 0 when never. */
  checkedAt: number;
  /** Why the last discovery failed ("" when it didn't). */
  problem: string;
}

/** Whether a step may run with `id` on this provider: one of its listed models, or the CLI default. */
export function offersModel(list: Pick<ProviderModels, "status" | "models">, id: string): boolean {
  if (list.status === "unavailable") return false;
  return id === CLI_DEFAULT || list.models.some((m) => m.id === id);
}
