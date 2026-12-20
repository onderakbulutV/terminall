// Who supervises an agent, and what it is told: how agents work in terminALL, the agent's own instructions, how its
// type's sub-agents work, the draft language and the developer's standing instructions.
import { tierOf, TIER_LABELS } from "@shared/modelTiers";
import { MODEL_PROVIDERS, type AgentModel, type ModelProvider } from "@shared/agentModels";
import type { Json } from "../json";
import { languageLine } from "./prompts";
import { DEFAULT_STEP_LIMIT, SUPERVISOR_SYSTEM, type StepModels } from "./protocol";
import { builtin, CUSTOM, type AgentType } from "./types";

export const MAX_REPLY = 2000;
export const PHASES = ["Plan", "Review", "Build and test", "Delivered"];
export const NO_SUPERVISOR = "An agent needs an AI supervisor. In Settings › Agent, choose Claude Code or Codex with your "
  + "plan (the built-in splitter can't supervise).";

// What an agent's log says about auto mode (the page shows these lines, as they are about what you allowed)
export const AUTO_ON = "Auto mode on: the agent approves its steps itself and allows what its background runs ask, "
  + "without asking you.";
export const AUTO_OFF = "Auto mode off: every step waits for your approval again.";
export const AUTO_ALLOWED = "Auto mode allowed:";
export const AUTO_HELD = "Auto mode left this for you:";

/** A provider that can supervise: it answers in a given JSON schema. */
export interface Supervisor {
  readonly label: string;
  readonly language: string;           // the draft language (Settings › Agent)
  readonly instructions: string;       // the developer's standing instructions
  /** The most characters a step may have (Settings › Agents); DEFAULT_STEP_LIMIT when not given. */
  readonly stepLimit?: number;
  /** The models it may choose for each step (Settings › Agents); null or missing: none. */
  readonly models?: StepModels;
  /** How hard each step thinks (Settings › Agents): "high", "xhigh" or "max"; missing: the run's own default. */
  readonly effort?: string;
  /** Every model each CLI lists now, to leave out an effort the step's model doesn't support; missing: kept. */
  readonly listed?: StepModels;
  ask(system: string, text: string, schema: Json): Promise<Json>;
}

/** The supervisor's instructions: how agents work in terminALL, the agent's own instructions (its "You are …"), how
 *  its type's sub-agents work (always, whatever the instructions say), the draft language, and the developer's
 *  standing instructions. */
export function systemFor(supervisor: Pick<Supervisor, "language" | "instructions" | "stepLimit" | "models">, agentType: AgentType | null = null,
  instructions = ""): string {
  const t = agentType ?? builtin(CUSTOM)!;
  let text = SUPERVISOR_SYSTEM + `\nThe step limit: ${stepLimitOf(supervisor)} characters of a task's goal and lists together.`;
  const ownPrompt = (instructions || "").trim() || t.instructions;
  if (ownPrompt) text += "\n\nThis agent's instructions, written by the developer:\n" + ownPrompt;
  if (t.mechanics()) text += "\n\n" + t.mechanics();
  const models = modelsLine(supervisor.models ?? null);
  if (models) text += "\n\n" + models;
  text += `\n${languageLine(supervisor.language || "English")}`;
  const own = (supervisor.instructions || "").trim();
  if (own) {
    text += "\n\nThe developer's standing instructions. Follow them when you write each task, unless the agent's "
      + `definition says otherwise:\n${own}`;
  }
  return text;
}

/** The most characters a step of this supervisor's may have. */
export const stepLimitOf = (supervisor: Pick<Supervisor, "stepLimit">): number => supervisor.stepLimit || DEFAULT_STEP_LIMIT;

const WORKER_NAMES: Record<ModelProvider, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok" };

/** How the supervisor chooses a model for each step, from the ones each CLI lists now ("" when it may choose none). */
export function modelsLine(models: StepModels): string {
  if (!models) return "";
  const list = (p: ModelProvider, listed: AgentModel[]) => (listed.length
    ? listed.map((m) => `${m.id}${m.label !== m.id ? ` (${m.label})` : ""} [${TIER_LABELS[tierOf(p, m.id)].toLowerCase()}`
      + `${m.isDefault ? ", its default" : ""}]`).join(", ")
    : "none listed: only its default");
  const workers = MODEL_PROVIDERS.filter((p) => models[p]);
  return [
    "Models for each step, as each worker's CLI lists them now. Set task.model to one of its worker's models, or \"\" to",
    "run the CLI's own default, and task.model_reason to why, in a few words. The choice is for that step only.",
    ...workers.map((p) => `- ${WORKER_NAMES[p]}: ${list(p, models[p] ?? [])}`),
    "Each model's tier is in brackets. Planning, reviewing and building steps run only on the strongest models, or \"\"",
    "for the CLI's default; a read-only helper step may use any listed model. Never choose a weaker model to save time",
    "or cost. A model below the step's tier is refused, so is one that isn't listed for the step's worker, and so is a",
    "model with task.agent \"any\".",
    "A sub-agent's step may also go to the other kind of worker when that suits it better: set task.agent to it and",
    "say why in task.model_reason; the sub-agent's part stays the same. A step that goes to a session already open",
    "keeps that session's model.",
  ].join("\n");
}
