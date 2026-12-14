// Who supervises an agent, and what it is told: how agents work in terminALL, the agent's own instructions, how its
// type's sub-agents work, the draft language and the developer's standing instructions.
import type { Json } from "../json";
import { languageLine } from "./prompts";
import { DEFAULT_STEP_LIMIT, SUPERVISOR_SYSTEM } from "./protocol";
import { builtin, CUSTOM, type AgentType } from "./types";

export const MAX_REPLY = 2000;
export const PHASES = ["Plan", "Review", "Build and test", "Delivered"];
export const NO_SUPERVISOR = "An agent needs an AI supervisor. In Settings › Agent, choose Claude Code or Codex with your "
  + "plan, or Claude with your Anthropic API key (the built-in splitter can't supervise).";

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
  ask(system: string, text: string, schema: Json): Promise<Json>;
}

/** The supervisor's instructions: how agents work in terminALL, the agent's own instructions (its "You are …"), how
 *  its type's sub-agents work (always, whatever the instructions say), the draft language, and the developer's
 *  standing instructions. */
export function systemFor(supervisor: Pick<Supervisor, "language" | "instructions" | "stepLimit">, agentType: AgentType | null = null,
  instructions = ""): string {
  const t = agentType ?? builtin(CUSTOM)!;
  let text = SUPERVISOR_SYSTEM + `\nThe step limit: ${stepLimitOf(supervisor)} characters of a task's goal and lists together.`;
  const ownPrompt = (instructions || "").trim() || t.instructions;
  if (ownPrompt) text += "\n\nThis agent's instructions, written by the developer:\n" + ownPrompt;
  if (t.mechanics()) text += "\n\n" + t.mechanics();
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
