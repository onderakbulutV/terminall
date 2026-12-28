// The agents' settings in the window's settings file: off until turned on.
import { SUPERVISOR_IDS } from "@shared/agents";
import { isObject } from "../json";
import { cut, length, type Cleaned } from "./cleaning";

export const AGENT_PROVIDERS = ["fake", ...SUPERVISOR_IDS] as const;
export const DRAFT_LANGUAGES = ["English", "Turkish", "German", "French", "Spanish", "same"] as const;
export const MAX_INSTRUCTIONS = 2000;
export const MAX_RULES = 600;
export const MAX_CHECK = 400;
export const AGENT_MINUTES = [0, 30, 60, 120, 240, 480] as const;
export const STEP_MINUTES = [0, 15, 30, 60, 120] as const;           // characters of a project's check command
export const MAX_CHECKED_PROJECTS = 100;
/** The longest step an agent may send, to choose from (characters of its goal and lists together); 4000 by default.
 *  Agents aim for about 1500: a short step keeps the session on it. */
export const STEP_LIMITS = [4000, 3000, 2000] as const;
/** How hard an agent's step thinks: high at least (Codex's own default is low), both Claude Code and Codex take these. */
export const STEP_EFFORTS = ["high", "xhigh", "max"] as const;
/** A model's id as its CLI takes it ("opus", "gpt-6.2-sol", "grok-4"). */
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\-\[\]]{0,63}$/;

/** Added to every prompt the agent sends (one line; the user can change or clear it in Settings › Supervisor). */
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
  /** The model each agent drafts and supervises with ("" its CLI's own default). */
  claude_model: string;
  codex_model: string;
  grok_model: string;
  instructions: string;
  rules: string;
  language: (typeof DRAFT_LANGUAGES)[number];
  step_limit: (typeof STEP_LIMITS)[number];
  step_models: boolean;
  /** The models each kind of worker's steps may run with, among those its CLI lists; [] allows every listed one. */
  claude_models: string[];
  codex_models: string[];
  grok_models: string[];
  step_effort: (typeof STEP_EFFORTS)[number];
  /** Each project's check command, by its folder: run before an agent there counts as done. */
  checks: Record<string, string>;
  /** Minutes an agent works on its own since you last answered, and a step's background run may take (0: no limit). */
  agent_minutes: (typeof AGENT_MINUTES)[number];
  step_minutes: (typeof STEP_MINUTES)[number];
  /** Before an agent's branch is pushed, its commit messages and pull request are checked against the commit rules. */
  commit_rules: boolean;
  /** While terminALL watches an agent's pull request, it asks before it pushes each fix. */
  watch_asks: boolean;
  /** Read-only helpers may run beside an agent's step while it works on its own. */
  helpers: boolean;
  /** An agent that works on its own may run steps that change different files at the same time. */
  side_by_side: boolean;
}

export const DEFAULT_AGENT: Readonly<AgentSettings> = {
  enabled: false, provider: "claude-code", claude_model: "", codex_model: "", grok_model: "", instructions: "", rules: DEFAULT_RULES,
  language: "English",
  step_limit: STEP_LIMITS[0],
  step_models: true,
  claude_models: [],
  codex_models: [],
  grok_models: [],
  step_effort: "high",
  checks: {},
  agent_minutes: 0,
  step_minutes: 0,
  commit_rules: true,
  watch_asks: false,
  helpers: false,
  side_by_side: false,
};

export const defaultAgent = (): AgentSettings => ({ ...DEFAULT_AGENT, claude_models: [], codex_models: [], grok_models: [],
  checks: {} });

/** Each drafting agent's model setting. */
export const DRAFT_MODEL_KEYS = { "claude-code": "claude_model", codex: "codex_model", grok: "grok_model" } as const;
/** Each kind of worker's step models setting. */
export const STEP_MODEL_KEYS = { claude: "claude_models", codex: "codex_models", grok: "grok_models" } as const;

/** The model the chosen provider drafts with ("" its CLI's default, and for the built-in splitter). */
export const draftModel = (s: AgentSettings): string => (s.provider === "fake" ? "" : s[DRAFT_MODEL_KEYS[s.provider]]);

/** The saved step models of each kind of worker. */
export const savedStepModels = (s: AgentSettings): Record<keyof typeof STEP_MODEL_KEYS, string[]> =>
  ({ claude: s.claude_models, codex: s.codex_models, grok: s.grok_models });

/** A model id as kept: "" (the CLI default) or a well-formed id; null when it is neither. Kept whether or not its CLI
 *  lists it right now. */
export function cleanModel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id === "" || MODEL_NAME.test(id) ? id : null;
}

/** Model ids as kept: only well-formed ones, each once. */
export function cleanModels(value: unknown): string[] {
  const names = (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string").map((v) => v.trim())
    .filter((v) => MODEL_NAME.test(v));
  return [...new Set(names)];
}

/** Claude Code's step models before they were discovered: a saved copy of exactly this was never edited. */
const OLD_DEFAULT_CLAUDE_MODELS: readonly string[] = ["claude-opus-5-5", "claude-fable-5-2"];
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

const oneOf =<T extends string | number>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);

export function cleanAgent(value: unknown): Cleaned<AgentSettings> {
  const out = defaultAgent();
  if (!isObject(value)) return { value: out, problems: ["agent is not an object — agents stay off"] };
  const problems: string[] = [];
  const has = (key: string) => Object.hasOwn(value, key);
  if (typeof value.enabled === "boolean") out.enabled = value.enabled;
  // the API key choice and the built-in splitter (it can't supervise) are gone: Claude Code on your plan
  if (value.provider === "anthropic" || value.provider === "fake") out.provider = "claude-code";
  else if (oneOf(AGENT_PROVIDERS, value.provider)) out.provider = value.provider;
  else if (has("provider")) problems.push("agent.provider: unknown provider — using Claude Code");
  for (const key of Object.values(DRAFT_MODEL_KEYS)) {
    // an older file's one model was Claude Code's
    const from = key === "claude_model" && !has(key) && has("model") ? "model" : key;
    if (!has(from)) continue;
    const id = cleanModel(value[from]);
    if (id !== null) out[key] = id;
    else problems.push(`agent.${from}: not a model id — using the CLI's default`);
  }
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
  if (typeof value.commit_rules === "boolean") out.commit_rules = value.commit_rules;
  if (typeof value.watch_asks === "boolean") out.watch_asks = value.watch_asks;
  if (typeof value.helpers === "boolean") out.helpers = value.helpers;
  if (typeof value.side_by_side === "boolean") out.side_by_side = value.side_by_side;
  for (const key of Object.values(STEP_MODEL_KEYS)) if (has(key)) out[key] = cleanModels(value[key]);
  if (sameList(out.claude_models, OLD_DEFAULT_CLAUDE_MODELS)) out.claude_models = [];     // never edited: every listed one
  if (oneOf(STEP_EFFORTS as readonly string[], value.step_effort)) out.step_effort = value.step_effort as AgentSettings["step_effort"];
  else if (has("step_effort")) problems.push("agent.step_effort: not high, xhigh or max — using high");
  for (const [key, choices] of [["agent_minutes", AGENT_MINUTES], ["step_minutes", STEP_MINUTES]] as const) {
    if (oneOf(choices as readonly number[], value[key])) out[key] = value[key] as never;
    else if (has(key)) problems.push(`agent.${key}: not one of ${choices.join(", ")} — no limit`);
  }
  if (has("checks")) {
    out.checks = cleanChecks(value.checks);
    if (!isObject(value.checks) || Object.keys(out.checks).length !== Object.keys(value.checks).length) {
      problems.push("agent.checks: kept only one-line commands for project folders");
    }
  }
  return { value: out, problems };
}

/** Check commands by absolute folder: one line each, at most MAX_CHECK characters; empty ones are dropped. */
function cleanChecks(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObject(value)) return out;
  for (const [root, command] of Object.entries(value).slice(0, MAX_CHECKED_PROJECTS)) {
    if (!root.startsWith("/") || typeof command !== "string") continue;
    const line = command.trim();
    if (line && !/[\r\n]/.test(line) && line.length <= MAX_CHECK) out[root] = line;
  }
  return out;
}
