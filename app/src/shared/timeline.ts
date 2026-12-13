// The session timeline as the window gets it (the "timeline" query): what Claude Code and Codex sessions and the
// terminals did, newest first. The core builds it (core/timeline); the window only draws it.

export const KINDS = ["prompt", "reply", "tool", "error", "terminal", "status", "sent"] as const;
export type EntryKind = (typeof KINDS)[number];

/** One line of the timeline. */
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

/** An entry as the window shows it, with its time written out. */
export interface EntryView extends Entry {
  time: string;    // "14:05:09" today, "12.12 09:30" before
  stamp: string;   // "2026-12-13 14:05:09"
}

/** A row's details, shown above its timeline. */
export interface TimelineMeta {
  provider: string;
  session: string;
  status: string;
  project: string;
  folder: string;
  model: string;
}

/** An open session whose history can't be shown, and why. */
export interface MissingHistory {
  key: string;
  session: string;
  provider: string;
  reason: string;
}

export interface Timeline {
  title: string;
  scope: "row" | "all";
  meta: TimelineMeta | null;
  hours: number;
  total: number;
  matched: number;
  entries: EntryView[];
  missing: MissingHistory[];
  notes: string[];
}

/** What the timeline query asks for: one row's timeline (sid) or every session's (all, or no sid), searched. */
export interface TimelineArgs {
  sid: string | null;
  all: boolean;
  query: string;
}
