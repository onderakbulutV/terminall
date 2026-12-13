// The Library view's rules, without the page: which entries a search finds, what an entry still needs, and
// the drafts the editor starts from. DOM-free, so it is tested in node.
import { MAX_STEPS, type ChainStep, type EntryDraft, type EntryKind, type LibraryEntry, type ParamValues } from "@shared/library";
import { rank } from "../../palette/fuzzy";

export const KIND_OPTIONS: [EntryKind, string][] = [
  ["prompt", "Prompt (Claude Code / Codex)"], ["command", "Command (terminal)"], ["chain", "Chain (General Agent Chat)"],
];

/** The entries a search finds, best first (all of them, in order, without a search). */
export function rankEntries(query: string, entries: LibraryEntry[]): LibraryEntry[] {
  return rank(query, entries, (e) => e.name, (e) => [e.description, e.text, e.kind], 200).map((r) => r.item);
}

/** The parameters that still need a value (no default, nothing filled in). */
export const missingParams = (entry: LibraryEntry, values: ParamValues): string[] =>
  entry.params.filter((p) => !p.default && !values[p.name]?.trim()).map((p) => p.name);

/** "Prompt — for a Claude Code or Codex session · a description". */
export function kindLine(entry: LibraryEntry): string {
  const what = entry.kind === "prompt" ? "Prompt — for a Claude Code or Codex session"
    : entry.kind === "command" ? "Command — for a terminal" : "Chain — fresh task cards in General Agent Chat";
  return entry.description ? `${what} · ${entry.description}` : what;
}

/** What a chain step waits for, as shown after its text. */
export function stepWaits(step: ChainStep, index: number): string {
  if (step.after < 0) return "";
  return step.after === index - 1 ? " (gets the previous step's answer)" : ` (gets step ${step.after + 1}'s answer)`;
}

const copySteps = (steps: ChainStep[]) => steps.map((s) => ({ ...s }));

export const newDraft = (): EntryDraft => ({ name: "", kind: "prompt", text: "", description: "", steps: [] });

export const editDraft = (e: LibraryEntry): EntryDraft =>
  ({ id: e.id, name: e.name, kind: e.kind, text: e.text, description: e.description, steps: copySteps(e.steps) });

export const duplicateDraft = (e: LibraryEntry): EntryDraft => ({ ...editDraft(e), id: undefined, name: `${e.name} (copy)` });

/** The draft as another kind: a new chain starts with two steps (Codex, then Claude with its answer). */
export function withKind(draft: EntryDraft, kind: EntryKind): EntryDraft {
  const steps = kind === "chain" && !draft.steps.length
    ? [{ agent: "codex" as const, text: "", after: -1 }, { agent: "claude" as const, text: "", after: 0 }]
    : draft.steps;
  return { ...draft, kind, steps };
}

/** Adds a step that gets the previous one's answer (at most MAX_STEPS). */
export const addStep = (steps: ChainStep[]): ChainStep[] =>
  (steps.length >= MAX_STEPS ? steps : [...steps, { agent: "claude", text: "", after: steps.length - 1 }]);

/** Removes a step (a chain keeps at least two); each step then gets the previous one's answer. */
export const removeStep = (steps: ChainStep[], index: number): ChainStep[] =>
  (steps.length <= 2 ? steps : steps.filter((_, i) => i !== index).map((s, i) => ({ ...s, after: i - 1 })));

/** The draft as saved: a chain keeps its steps, the others none. */
export const toSave = (draft: EntryDraft): EntryDraft => ({ ...draft, steps: draft.kind === "chain" ? draft.steps : [] });
