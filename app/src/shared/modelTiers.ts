// How strong each listed model is, and the least a step's role may run with. Planning, reviewing and building steps
// run only on the strongest models; a read-only helper step may use any listed model. A CLI's own default is always
// allowed: it is the model its maker recommends. A model these rules don't know is unclassified, so it only helps.
import type { ModelProvider } from "@shared/agentModels";

export type Tier = "strongest" | "strong" | "fast" | "unclassified";
export type StepRole = "plan" | "review" | "build" | "read";

const RULES: Record<ModelProvider, [RegExp, Tier][]> = {
  claude: [[/opus|fable|mythos/i, "strongest"], [/sonnet/i, "strong"], [/haiku/i, "fast"]],
  codex: [[/astra/i, "strongest"], [/(^|[-.])sol\b/i, "strong"], [/luna|mini|nano/i, "fast"]],
  grok: [],
};

const RANK: Record<Tier, number> = { unclassified: 0, fast: 1, strong: 2, strongest: 3 };
const FLOOR: Record<StepRole, Tier> = { plan: "strongest", review: "strongest", build: "strongest", read: "unclassified" };

export const TIER_LABELS: Record<Tier, string> = {
  strongest: "Strongest", strong: "Strong", fast: "Fast", unclassified: "Unclassified",
};

/** A listed model's tier, by its id. */
export function tierOf(provider: ModelProvider, model: string): Tier {
  return RULES[provider].find(([rule]) => rule.test(model))?.[1] ?? "unclassified";
}

/** A sub-agent's role: the planner plans, a read-only one named for reviewing reviews, another read-only one helps,
 *  and the rest build. A step without a sub-agent builds. */
export function roleOf(slot: { id: string; label: string; readOnly: boolean; keepsPlan: boolean } | null | undefined): StepRole {
  if (!slot) return "build";
  if (slot.keepsPlan) return "plan";
  if (slot.readOnly) return /review|check|verif|test/i.test(`${slot.id} ${slot.label}`) ? "review" : "read";
  return "build";
}

/** Whether a step in this role may run with `model` ("" the CLI's own default, always allowed). */
export const allowedFor = (role: StepRole, provider: ModelProvider, model: string): boolean =>
  !model || RANK[tierOf(provider, model)] >= RANK[FLOOR[role]];

/** The least tier a role runs with. */
export const floorOf = (role: StepRole): Tier => FLOOR[role];
