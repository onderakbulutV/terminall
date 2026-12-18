// General Agent Chat's settings in the window's settings file: off until turned on.
import { isObject } from "../json";
import { cut, length, type Cleaned } from "./cleaning";

export const AGENT_PROVIDERS = ["fake", "claude-code", "codex"] as const;
export const AGENT_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;
export const DRAFT_LANGUAGES = ["English", "Turkish", "German", "French", "Spanish", "same"] as const;
export const MAX_INSTRUCTIONS = 2000;
export const MAX_RULES = 600;
/** The longest step an agent may send, to choose from (characters of its goal and lists together); 4000 by default.
 *  Agents aim for about 1500: a short step keeps the session on it. */
export const STEP_LIMITS = [4000, 3000, 2000] as const;
/** The Claude models an agent's step may run with: strong ones only, the one for every step first (Opus), then the
 *  one for the hardest problems (Fable). */
export const STEP_CLAUDE_MODELS = ["claude-opus-5-5", "claude-fable-5-2"] as const;
/** How hard an agent's step thinks: high at least (Codex's own default is low), both Claude Code and Codex take these. */
export const STEP_EFFORTS = ["high", "xhigh", "max"] as const;
/** A model's name as Claude Code and Codex take it ("claude-sonnet-5-5", "gpt-6.2-sol"); a few per kind of worker. */
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\-\[\]]{0,63}$/;
export const MAX_STEP_MODELS = 8;

/** Added to every prompt the agent sends (one line; the user can change or clear it in Settings › Agent). */
export const DEFAULT_RULES = "When you commit, write each commit message as a single English sentence, add no Co-Authored-By "
  + "or other trailer lines, and make a separate commit for each feature. Create a new branch for each "
  + "development or new feature and do the work there, never directly on main.";
/** Earlier defaults: a saved copy of one of these was never edited, so it moves to the current default. */
const OLD_DEFAULT_RULES: readonly string[] = [
  "When you commit, write each commit message as a single English sentence, add no "
  + "Co-Authored-By or other trailer lines, and make a separate commit for each feature.",
];

export interface AgentSettings {
  enabled: boolean;
  provider: (typeof AGENT_PROVIDERS)[number];
  model: (typeof AGENT_MODELS)[number];
  instructions: string;
  rules: string;
  language: (typeof DRAFT_LANGUAGES)[number];
  step_limit: (typeof STEP_LIMITS)[number];
  step_models: boolean;
  claude_models: string[];
  codex_models: string[];
  step_effort: (typeof STEP_EFFORTS)[number];
}

export const DEFAULT_AGENT: Readonly<AgentSettings> = {
  enabled: false, provider: "fake", model: "claude-opus-5-5", instructions: "", rules: DEFAULT_RULES, language: "English",
  step_limit: STEP_LIMITS[0],
  step_models: true,
  claude_models: [...STEP_CLAUDE_MODELS],
  codex_models: [],
  step_effort: "high",
};

export const defaultAgent = (): AgentSettings =>
  ({ ...DEFAULT_AGENT, claude_models: [...DEFAULT_AGENT.claude_models], codex_models: [...DEFAULT_AGENT.codex_models] });

/** Model names as kept: only well-formed ones, each once, a few at most. */
export function cleanModels(value: unknown, allowed?: readonly string[]): string[] {
  const names = (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string").map((v) => v.trim())
    .filter((v) => MODEL_NAME.test(v) && (!allowed || allowed.includes(v)));
  return [...new Set(names)].slice(0, MAX_STEP_MODELS);
}

const oneOf = <T extends string | number>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);

export function cleanAgent(value: unknown): Cleaned<AgentSettings> {
  const out = defaultAgent();
  if (!isObject(value)) return { value: out, problems: ["agent is not an object — General Agent Chat stays off"] };
  const problems: string[] = [];
  const has = (key: string) => Object.hasOwn(value, key);
  if (typeof value.enabled === "boolean") out.enabled = value.enabled;
  if (oneOf(AGENT_PROVIDERS, value.provider)) out.provider = value.provider;
  else if (value.provider === "anthropic") out.provider = "claude-code";      // the API key choice is gone: Claude on your plan
  else if (has("provider")) problems.push("agent.provider: unknown provider — using the built-in splitter");
  if (oneOf(AGENT_MODELS, value.model)) out.model = value.model;
  else if (has("model")) problems.push(`agent.model: unknown model — using ${DEFAULT_AGENT.model}`);
  if (typeof value.instructions === "string") {
    const text = value.instructions.replace(/\r/g, "").trim();
    out.instructions = cut(text, MAX_INSTRUCTIONS);
    if (length(text) > MAX_INSTRUCTIONS) problems.push(`agent.instructions: cut to ${MAX_INSTRUCTIONS} characters`);
  } else if (has("instructions")) problems.push("agent.instructions: not text — left empty");
  if (typeof value.rules === "string") {
    const text = value.rules.split(/\s+/).filter(Boolean).join(" ");      // typed as one line
    out.rules = OLD_DEFAULT_RULES.includes(text) ? DEFAULT_RULES : cut(text, MAX_RULES);
    if (length(text) > MAX_RULES) problems.push(`agent.rules: cut to ${MAX_RULES} characters`);
  } else if (has("rules")) problems.push("agent.rules: not text — using the default");
  if (oneOf(DRAFT_LANGUAGES, value.language)) out.language = value.language;
  else if (has("language")) problems.push("agent.language: unknown language — drafting in English");
  if (oneOf(STEP_LIMITS as readonly number[], value.step_limit)) out.step_limit = value.step_limit as AgentSettings["step_limit"];
  else if (has("step_limit")) problems.push(`agent.step_limit: not one of ${STEP_LIMITS.join(", ")} — using ${DEFAULT_AGENT.step_limit}`);
  if (typeof value.step_models === "boolean") out.step_models = value.step_models;
  if (has("claude_models")) out.claude_models = cleanModels(value.claude_models, STEP_CLAUDE_MODELS);   // never a smaller one
  if (has("codex_models")) out.codex_models = cleanModels(value.codex_models);
  if (oneOf(STEP_EFFORTS as readonly string[], value.step_effort)) out.step_effort = value.step_effort as AgentSettings["step_effort"];
  else if (has("step_effort")) problems.push("agent.step_effort: not high, xhigh or max — using high");
  return { value: out, problems };
}
