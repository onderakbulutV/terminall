// The models Settings and the model menus offer, from what each agent's CLI lists (no fixed names): the CLI default
// always, the listed models, and a saved id its CLI doesn't list now, marked. DOM-free, so it is tested in node.
import { AGENT_IDS, supervisorId, type SupervisorId } from "@shared/agents";
import { CLI_DEFAULT, CLI_DEFAULT_LABEL, type AgentModel, type ModelProvider, type ProviderModels } from "@shared/agentModels";
import type { AgentSettings } from "@shared/settings";
import { compareVersions, versionIn } from "@shared/versions";

export type ModelLists = Partial<Record<ModelProvider, ProviderModels>>;
export type DraftingCli = SupervisorId;

/** Each drafting agent's model setting, and whose CLI lists its models. */
export const DRAFT_MODEL_KEYS = { "claude-code": "claude_model", codex: "codex_model", grok: "grok_model" } as const satisfies
  Record<DraftingCli, keyof AgentSettings>;
export const DRAFT_LISTS = Object.fromEntries(AGENT_IDS.map((a) => [supervisorId(a), a])) as Record<DraftingCli, ModelProvider>;
/** Each kind of worker's allowed step models ([] allows every listed one). */
export const STEP_MODEL_KEYS = { claude: "claude_models", codex: "codex_models", grok: "grok_models" } as const satisfies
  Record<ModelProvider, keyof AgentSettings>;

export const isDraftingCli = (provider: string): provider is DraftingCli => Object.hasOwn(DRAFT_MODEL_KEYS, provider);

export const NOT_LISTED = "not listed now";

export interface ModelChoice {
  id: string;
  label: string;
  /** False for a saved id its CLI doesn't list now. */
  listed: boolean;
  /** Behind "Older models". */
  older?: true;
}

export const OLDER_MODELS = "Older models";

/** A model's name without its version: "Opus 5.6" and "Opus 5.5" are the same one, "Opus 5.6 (1M context)" another. */
const familyOf = (label: string): string => label.replace(versionIn(label), " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The ids of the older models: those the CLI calls older, and those with a newer version of the same model listed. */
export function olderModels(models: readonly AgentModel[]): Set<string> {
  const newest = new Map<string, string>();
  for (const m of models) {
    const version = versionIn(m.label), family = familyOf(m.label), best = newest.get(family);
    if (version && (!best || compareVersions(version, best) > 0)) newest.set(family, version);
  }
  const old = models.filter((m) => {
    const version = versionIn(m.label), best = newest.get(familyOf(m.label));
    return m.older || (!!version && !!best && compareVersions(version, best) < 0);
  });
  return new Set(old.length < models.length ? old.map((m) => m.id) : []);
}

/** The rows shown at once and the ones behind "Older models"; the chosen model is always among the first. */
export function splitOlder<T extends ModelChoice>(rows: readonly T[], chosen = CLI_DEFAULT): { current: T[]; older: T[] } {
  const behind = (r: T) => !!r.older && r.id !== chosen;
  return { current: rows.filter((r) => !behind(r)), older: rows.filter(behind) };
}

/** The CLI default's name, with the model it stands for when the CLI says which. */
export function defaultLabel(models: readonly AgentModel[] = []): string {
  const d = models.find((m) => m.isDefault);
  return d ? `${CLI_DEFAULT_LABEL} (${d.label})` : CLI_DEFAULT_LABEL;
}

/** A model's name as its CLI lists it, else its id; the CLI default's name for "". */
export function modelLabel(id: string, models: readonly AgentModel[] = []): string {
  if (id === CLI_DEFAULT) return defaultLabel(models);
  return models.find((m) => m.id === id)?.label || id;
}

/** What a drafting model's menu offers: the CLI default, every listed model, and the saved one when it isn't listed. */
export function draftChoices(list: ProviderModels | undefined, saved: string): ModelChoice[] {
  const models = list?.models ?? [];
  const older = olderModels(models);
  const out: ModelChoice[] = [{ id: CLI_DEFAULT, label: defaultLabel(models), listed: true },
    ...models.map((m) => ({ id: m.id, label: m.label, listed: true, ...(older.has(m.id) ? { older: true as const } : {}) }))];
  if (saved !== CLI_DEFAULT && !models.some((m) => m.id === saved)) {
    // marked only once the list has come: while it loads, nothing is known to be missing
    out.push(list ? { id: saved, label: `${saved} (${NOT_LISTED})`, listed: false } : { id: saved, label: saved, listed: true });
  }
  return out;
}

export interface StepRow extends ModelChoice {
  allowed: boolean;
  /** The model the CLI default stands for. */
  isDefault: boolean;
}

/** A worker's step models: every listed one, then each saved id its CLI doesn't list now (none before the list has
 *  come, so nothing is switched before it is known). */
export function stepRows(list: ProviderModels | undefined, saved: readonly string[]): StepRow[] {
  if (!list) return [];
  const models = list.models;
  const older = olderModels(models);
  const rows: StepRow[] = models.map((m) => ({ id: m.id, label: m.label, listed: true, isDefault: m.isDefault,
    allowed: !saved.length || saved.includes(m.id), ...(older.has(m.id) ? { older: true as const } : {}) }));
  for (const id of saved) {
    if (!models.some((m) => m.id === id)) rows.push({ id, label: id, listed: false, isDefault: false, allowed: true });
  }
  return rows;
}

/** Whether a row may be switched off: never the last allowed one while the CLI lists models, as an empty list would
 *  allow them all again. */
export function canSwitchOff(rows: readonly StepRow[], id: string): boolean {
  const row = rows.find((r) => r.id === id);
  if (!row?.allowed) return true;
  return !rows.some((r) => r.listed) || rows.filter((r) => r.allowed).length > 1;
}

/** The saved list after switching a model on or off: switching one off while every listed one is allowed ([]) writes
 *  the others out, and a list that allows exactly the listed models goes back to []. */
export function switchStepModel(saved: readonly string[], rows: readonly StepRow[], id: string, on: boolean): string[] {
  const listed = rows.filter((r) => r.listed).map((r) => r.id);
  if (!on && !canSwitchOff(rows, id)) return [...saved];
  const allowed = saved.length ? [...saved] : [...listed];
  const next = on ? (allowed.includes(id) ? allowed : [...allowed, id]) : allowed.filter((x) => x !== id);
  const everyListed = listed.length > 0 && next.length === listed.length && listed.every((x) => next.includes(x));
  return everyListed ? [] : next;
}

const clockTime = (seconds: number): string =>
  new Date(seconds * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** One line on how far a CLI's list can be trusted ("" when it is fresh). */
export function listStatus(list: ProviderModels | undefined, loading: boolean, time: (seconds: number) => string = clockTime): string {
  if (!list) return loading ? "Looking for its models…" : "Its models couldn't be read. Only its own default is offered.";
  switch (list.status) {
    case "ready": return "";
    case "stale": return `Couldn't ask it again, so these are the models it listed at ${time(list.checkedAt)}.`;
    case "default-only": return "It hasn't listed its models yet, so only its own default is offered.";
    case "unavailable": return "Not installed on this Mac. Only its own default is kept.";
  }
}
