// One entry of the library: a named prompt (for Claude Code and Codex) or a command (for terminals).
import { arr, isObject, type Json } from "../json";
import { cut, length } from "../config/cleaning";
import { params, type Param } from "./params";
import { cleanCommand, textOf } from "./text";

export const KINDS = ["prompt", "command"] as const;
export type EntryKind = (typeof KINDS)[number];

export const MAX_ENTRIES = 500;
export const MAX_NAME = 80;
export const MAX_TEXT = 6000;
export const MAX_DESCRIPTION = 300;

/** As saved in library.json. */
export interface Entry {
  id: string;
  name: string;
  kind: EntryKind;
  text: string;
  description: string;
  tags: string[];
}

export type Checked<T> = { value: T; error: "" } | { value: null; error: string };

const ID = /^[\p{L}\p{N}_-]{1,40}$/u;

/** The parameters of an entry. */
export const entryParams = (entry: Entry): Param[] => params(entry.text);

/** An entry from what the page or the file sent, or why it can't be one. `newId` names an entry
 *  that came without a valid id. */
export function checkEntry(data: unknown, newId: () => string): Checked<Entry> {
  if (!isObject(data)) return { value: null, error: "not an entry" };
  const name = cut(cleanCommand(textOf(data.name)), MAX_NAME);
  const text = textOf(data.text).trim();
  if (!name) return { value: null, error: "it needs a name" };
  const kind = data.kind;
  if (!(KINDS as readonly unknown[]).includes(kind)) return { value: null, error: `“${name}”: kind must be prompt or command` };
  if (!text) return { value: null, error: `“${name}”: it needs some text` };
  if (length(text) > MAX_TEXT) return { value: null, error: `“${name}”: the text is longer than ${MAX_TEXT} characters` };
  return {
    value: {
      id: entryId(data) || newId(), name, kind: kind as EntryKind, text,
      description: cut(cleanCommand(textOf(data.description)), MAX_DESCRIPTION), tags: tagsOf(data),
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
