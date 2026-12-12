// One line of the session timeline, and the small helpers that make one.
import { crc32 } from "node:zlib";

export const KINDS = ["prompt", "reply", "tool", "error", "terminal", "status", "sent"] as const;
export type EntryKind = (typeof KINDS)[number];

/** The provider label shown in the timeline (shorter than the report's "Claude Code"). */
export const AGENT_LABEL: Record<string, string> = { claude: "Claude", codex: "Codex" };

export interface Entry {
  id: string;
  ts: number;
  kind: EntryKind;
  provider: string;       // Claude / Codex / Terminal / ""
  session: string;        // the row's name
  key: string;            // the row's key (session id or terminal key)
  project: string;
  title: string;
  tool: string;
  detail: string;
  output: string;
  status: string;         // done · 12s / failed / running / Exit 0 · 2s / Exit status unknown / ""
  agent: boolean;         // done by a subagent
  folder: string;         // a recorded shell command's starting folder
  failed: boolean;        // a recorded shell command that exited with a nonzero status
}

/** The fields an entry needs; the rest default to empty. */
export type EntryInit = Pick<Entry, "id" | "ts" | "kind" | "provider" | "session" | "key" | "project" | "title">
  & Partial<Entry>;

export function makeEntry(init: EntryInit): Entry {
  return { tool: "", detail: "", output: "", status: "", agent: false, folder: "", failed: false, ...init };
}

/** All of an entry's searchable text, lower case. */
export function haystack(e: Entry): string {
  return [e.title, e.detail, e.output, e.session, e.project, e.provider, e.kind, e.tool, e.status, e.folder]
    .join("\n").toLowerCase();
}

/** A stable id: the row, the kind, the time and a checksum of the title. */
export function entryId(key: string, kind: string, ts: number, title: string): string {
  return `${key}|${kind}|${ts.toFixed(3)}|${(crc32(title) >>> 0).toString(16)}`;
}

// Control characters (other than newline and tab) and bidirectional overrides are shown as escapes,
// so a recorded command can't move the cursor, ring, or reorder the text around it
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Text shown exactly as typed, with control characters made visible (\x1b, \u202e). */
export function literal(text: string): string {
  return text.replace(CONTROL, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x100 ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
  });
}
