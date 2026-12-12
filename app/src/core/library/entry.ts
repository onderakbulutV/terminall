// One entry of the library: a named prompt (for Claude Code and Codex), a command (for terminals) or a
// chain template (for General Agent Chat). A chain template holds its steps only: the text of each, which
// agent it is for and which earlier step's answer it needs. Never approvals, sessions or answers.
import { arr, isObject, type Json } from "../json";
import { cut, length } from "../config/cleaning";
import { params, type Param } from "./params";
import { cleanCommand, textOf } from "./text";

export const KINDS = ["prompt", "command", "chain"] as const;
export const AGENTS = ["claude", "codex", "any"] as const;
export type EntryKind = (typeof KINDS)[number];
export type StepAgent = (typeof AGENTS)[number];

export const MAX_STEPS = 8;
export const MAX_STEP = 600;          // characters in a chain step: it becomes its card's goal
export const MAX_ENTRIES = 500;
export const MAX_NAME = 80;
export const MAX_TEXT = 6000;
export const MAX_DESCRIPTION = 300;

export interface ChainStep {
  agent: StepAgent;
  text: string;
  /** The index of the step whose answer it needs, or -1 for none. */
  after: number;
}

/** As saved in library.json. */
export interface Entry {
  id: string;
  name: string;
  kind: EntryKind;
  text: string;
  description: string;
  tags: string[];
  steps: ChainStep[];
}

export type Checked<T> = { value: T; error: "" } | { value: null; error: string };

const ID = /^[\p{L}\p{N}_-]{1,40}$/u;

/** The parameters of an entry: a chain's, from all its steps. */
export function entryParams(entry: Entry): Param[] {
  if (entry.kind !== "chain") return params(entry.text);
  const out: Param[] = [];
  for (const p of entry.steps.flatMap((s) => params(s.text))) {
    if (!out.some((q) => q.name === p.name)) out.push(p);
  }
  return out;
}

/** A chain's steps from untrusted input, or why they can't be steps. */
export function checkSteps(raw: unknown, name: string): Checked<ChainStep[]> {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_STEPS) {
    return { value: null, error: `“${name}”: a chain needs 2 to ${MAX_STEPS} steps` };
  }
  const steps: ChainStep[] = [];
  for (const [i, s] of raw.entries()) {
    if (!isObject(s)) return { value: null, error: `“${name}”: step ${i + 1} isn't a step` };
    const text = cleanCommand(textOf(s.text));
    if (!text || length(text) > MAX_STEP) {
      return { value: null, error: `“${name}”: step ${i + 1} needs text (at most ${MAX_STEP} characters)` };
    }
    const agent = (AGENTS as readonly unknown[]).includes(s.agent) ? (s.agent as StepAgent) : "any";
    const after = Object.hasOwn(s, "after") ? s.after : i - 1;
    const valid = typeof after === "number" && Number.isInteger(after) && after >= -1 && after < i;
    steps.push({ agent, text, after: valid ? after : i - 1 });      // a step waits for an earlier one, or for none
  }
  return { value: steps, error: "" };
}

const AGENT_LABEL: Record<StepAgent, string> = { claude: "Claude", codex: "Codex", any: "Any agent" };

/** "Codex: Review … → Claude: Implement …": a chain's text, shown in the list. */
export function chainSummary(steps: ChainStep[]): string {
  return steps.map((s) => `${AGENT_LABEL[s.agent]}: ${cut(cleanCommand(s.text), 60)}`).join(" → ");
}

/** An entry from what the page or the file sent, or why it can't be one. `newId` names an entry
 *  that came without a valid id. */
export function checkEntry(data: unknown, newId: () => string): Checked<Entry> {
  if (!isObject(data)) return { value: null, error: "not an entry" };
  const name = cut(cleanCommand(textOf(data.name)), MAX_NAME);
  let text = textOf(data.text).trim();
  if (!name) return { value: null, error: "it needs a name" };
  const kind = data.kind;
  if (!(KINDS as readonly unknown[]).includes(kind)) return { value: null, error: `“${name}”: kind must be prompt or command` };
  let steps: ChainStep[] = [];
  if (kind === "chain") {
    const checked = checkSteps(data.steps, name);
    if (!checked.value) return checked;
    steps = checked.value;
    text = chainSummary(steps);
  }
  if (!text) return { value: null, error: `“${name}”: it needs some text` };
  if (length(text) > MAX_TEXT) return { value: null, error: `“${name}”: the text is longer than ${MAX_TEXT} characters` };
  return {
    value: {
      id: entryId(data) || newId(), name, kind: kind as EntryKind, text,
      description: cut(cleanCommand(textOf(data.description)), MAX_DESCRIPTION), tags: tagsOf(data), steps,
    },
    error: "",
  };
}

/** The id the data came with, when it is a valid one; else "". */
export const entryId = (data: Json): string => (typeof data.id === "string" && ID.test(data.id) ? data.id : "");

function tagsOf(data: Json): string[] {
  return arr(data.tags)
    .filter((t): t is string => typeof t === "string" && Boolean(cleanCommand(t)))
    .map((t) => cut(cleanCommand(t), 30))
    .slice(0, 10);
}
