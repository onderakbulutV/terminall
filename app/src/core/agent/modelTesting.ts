// Made-up model lists for tests.
import type { AgentModel, ModelProvider, ProviderModels } from "@shared/agentModels";

/** A listed model with its id as its label. */
export const listed = (id: string, isDefault = false): AgentModel => ({ id, label: id, isDefault });

/** A provider's list as the catalog gives it. */
export const providerList = (provider: ModelProvider, ids: string[], status: ProviderModels["status"] = "ready"): ProviderModels =>
  ({ provider, status, models: ids.map((id) => listed(id)), checkedAt: 1, problem: "" });
