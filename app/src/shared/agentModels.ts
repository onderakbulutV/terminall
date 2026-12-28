// The models each coding agent's CLI offers, as discovered from the CLI itself (no fixed lists).

import { AGENT_IDS, type AgentId } from "./agents";

/** The agents whose models are discovered. */
export const MODEL_PROVIDERS = AGENT_IDS;
export type ModelProvider = AgentId;

/** One model as a CLI lists it. */
export interface AgentModel {
  /** What the CLI takes as its model argument. */
  id: string;
  label: string;
  /** The CLI's own default. */
  isDefault: boolean;
  /** The efforts it supports, when the CLI says. */
  efforts?: string[];
  /** The CLI itself lists it among its older ones. */
  older?: true;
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

