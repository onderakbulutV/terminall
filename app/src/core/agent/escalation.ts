// A step after a failure runs one tier up: first with more effort, then on the strongest model its worker may use.
// DOM-free; the supervisor (supervisor.ts) decides when, this decides what.
import { olderModels, tierOf, type Tier } from "@shared/modelTiers";
import type { ModelProvider } from "@shared/agentModels";
import type { StepModels, Task } from "./protocol";

export const EFFORTS = ["high", "xhigh", "max"] as const;
const RANK: Record<Tier, number> = { unclassified: 0, fast: 1, strong: 2, strongest: 3 };
const PROVIDERS: readonly string[] = ["claude", "codex", "grok"];

/** How far a step goes up: 1, one effort higher; 2, also the strongest allowed model. */
export type Level = 1 | 2;

/** The task one tier up, and what changed in a few words ("" when nothing could go up). `allowed`: the models the
 *  step may use; `listed`: what each CLI lists, for the efforts a model takes. */
export function escalate(task: Task, level: Level, allowed: StepModels, listed: StepModels): { task: Task; changed: string } {
  const provider = PROVIDERS.includes(task.agent) ? task.agent as ModelProvider : null;
  let model = task.model ?? "";
  if (level === 2 && provider) {
    const choices = allowed?.[provider] ?? [];
    const older = olderModels(listed?.[provider] ?? choices);
    const rank = (id: string) => RANK[tierOf(provider, id)] - (older.has(id) ? 0.5 : 0);        // behind the newest of its kind
    const best = [...choices].sort((a, b) => rank(b.id) - rank(a.id))[0];
    if (best && (!model || rank(best.id) > rank(model))) model = best.id;
  }
  const takes = (effort: string) => {
    const runs = provider ? (listed?.[provider] ?? []).find((m) => (model ? m.id === model : m.isDefault)) : undefined;
    return !runs?.efforts || runs.efforts.includes(effort);
  };
  const now = EFFORTS.indexOf((task.effort || "high") as (typeof EFFORTS)[number]);
  const wanted = level === 2 ? EFFORTS.length - 1 : Math.min(now + 1, EFFORTS.length - 1);
  let effort = task.effort ?? "";
  for (let i = wanted; i > now; i -= 1) {
    if (takes(EFFORTS[i])) {
      effort = EFFORTS[i];
      break;
    }
  }
  const changed = [model !== (task.model ?? "") ? `model ${model}` : "", effort !== (task.effort ?? "") ? `${effort} effort` : ""]
    .filter(Boolean).join(", ");
  return { task: { ...task, model, effort }, changed };
}
