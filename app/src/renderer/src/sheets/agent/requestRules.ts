// The message fields' rules, without the page: their counter, ⌘Enter, when a field may be emptied, and how the model
// is named. DOM-free, so it is tested in node.
import type { AgentModel } from "@shared/agentModels";

const thousands = (n: number) => n.toLocaleString("en-US");

/** The counter under a field: "n / max", and whether it is over. */
export function counter(text: string, max: number): { text: string; over: boolean } {
  const n = text.trim().length;
  return { text: `${thousands(n)} / ${thousands(max)}`, over: n > max };
}

export { isSubmitKey } from "../../components/submitKey";

/** Whether a field may be emptied after its text was sent: only if it still holds what was sent. */
export const clearAfter = (sent: string, now: string): boolean => now.trim() === sent.trim();

const PROVIDER_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", grok: "Grok", fake: "Built-in splitter" };

/** A model's name as its CLI lists it (when `models` has it), else its id. */
export const modelLabel = (model: string, models: readonly AgentModel[] = []): string =>
  models.find((m) => m.id === model)?.label || model;

/** Who supervises, as the model button shows it: the model's name from its CLI's list, else the provider's (its CLI's
 *  default). */
export function draftedByLabel(provider: string, model: string, models: readonly AgentModel[] = []): string {
  if (provider === "fake") return PROVIDER_NAMES.fake;
  return model ? modelLabel(model, models) : PROVIDER_NAMES[provider] || provider;
}
