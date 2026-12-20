// The Library view's rules, without the page: which entries a search finds, what an entry still needs, and
// the drafts the editor starts from. DOM-free, so it is tested in node.
import type { EntryDraft, EntryKind, LibraryEntry, ParamValues } from "@shared/library";
import { rank } from "../../palette/fuzzy";

export const KIND_OPTIONS: [EntryKind, string][] = [
  ["prompt", "Prompt (Claude Code / Codex)"], ["command", "Command (terminal)"],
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
  const what = entry.kind === "prompt" ? "Prompt — for a Claude Code or Codex session" : "Command — for a terminal";
  return entry.description ? `${what} · ${entry.description}` : what;
}

export const newDraft = (): EntryDraft => ({ name: "", kind: "prompt", text: "", description: "" });

export const editDraft = (e: LibraryEntry): EntryDraft =>
  ({ id: e.id, name: e.name, kind: e.kind, text: e.text, description: e.description });

export const duplicateDraft = (e: LibraryEntry): EntryDraft => ({ ...editDraft(e), id: undefined, name: `${e.name} (copy)` });

/** The draft as another kind. */
export const withKind = (draft: EntryDraft, kind: EntryKind): EntryDraft => ({ ...draft, kind });
