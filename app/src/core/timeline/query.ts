// Searching the timeline: words that must all appear, and "is:error" style kind filters.
import { haystack, KINDS, type Entry } from "./entry";

/** is:failed-command: recorded shell commands with a nonzero exit status. */
export const FAILED_COMMAND = "failed-command";
const ERROR_ALIASES = new Set(["failed", "failure", "errors"]);
const KIND_NAMES = new Set<string>(KINDS);

export interface Query {
  words: string[];
  kinds: Set<string>;
}

/** Words that must all appear (case-insensitive), and kinds from "is:error" style filters. */
export function parseQuery(query: string): Query {
  const words: string[] = [];
  const kinds = new Set<string>();
  for (const w of (query || "").toLowerCase().split(/\s+/).filter(Boolean)) {
    const name = w.startsWith("is:") ? w.slice(3) : null;
    if (name === FAILED_COMMAND) kinds.add(FAILED_COMMAND);
    else if (name !== null && KIND_NAMES.has(name)) kinds.add(name);
    else if (name !== null && ERROR_ALIASES.has(name)) kinds.add("error");
    else words.push(w);
  }
  return { words, kinds };
}

/** Does the entry pass the kind filters and contain every word? */
export function matches(entry: Entry, { words, kinds }: Query, hay?: string): boolean {
  if (kinds.size && !kinds.has(entry.kind) && !(kinds.has(FAILED_COMMAND) && entry.failed)) return false;
  const text = hay ?? haystack(entry);
  return words.every((w) => text.includes(w));
}
