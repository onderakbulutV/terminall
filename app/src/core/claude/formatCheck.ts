// Notices when Claude Code's files no longer look the way the parser expects. They are internal and
// undocumented, so a new version can change them; the parser then skips what it can't read, and the dashboard
// would quietly show too little. This turns the parser's counts into short warnings instead.
import type { Json } from "../json";
import { RAW_BUSY, RAW_IDLE, RAW_SHELL, RAW_WAITING, type Session } from "./session";

const KNOWN_STATUSES = new Set([RAW_BUSY, RAW_IDLE, RAW_WAITING, RAW_SHELL]);
const MIN_BAD = 5;                  // a few odd lines are noise…
const BAD_SHARE = 0.05;             // …more than 5% of a session's messages is a pattern
const MIN_LINES_FOR_SILENCE = 50;

export interface FormatIssue {
  kind: "session-file" | "status" | "messages" | "silent";
  text: string;
}

/** Each sign of a format change, from the open sessions only (old transcripts can be from older versions). */
export function formatIssues(records: Json[], malformed: number, sessions: Session[]): FormatIssue[] {
  const issues: FormatIssue[] = [];
  if (malformed) {
    issues.push({ kind: "session-file", text: `${malformed} session file${malformed > 1 ? "s" : ""} without a session id or pid` });
  }
  const unknown = [...new Set(records.filter((r) => !KNOWN_STATUSES.has(r.status as string)).map((r) => String(r.status ?? "none")))].sort();
  if (unknown.length) issues.push({ kind: "status", text: `unknown session status ${unknown.join(", ")}` });
  const live = sessions.filter((s) => s.live);
  const transcripts = live.flatMap((s) => s.transcripts);
  const good = transcripts.reduce((n, t) => n + t.records, 0);
  const bad = transcripts.reduce((n, t) => n + t.bad, 0);
  if (bad >= MIN_BAD && bad > BAD_SHARE * (good + bad)) {
    issues.push({ kind: "messages", text: `${bad} of ${good + bad} messages in open sessions couldn't be read` });
  }
  const silent = live.filter((s) => s.main && s.main.linesSeen >= MIN_LINES_FOR_SILENCE && !s.main.records).map((s) => s.name);
  if (silent.length) issues.push({ kind: "silent", text: `no messages found in the transcript of ${silent.join(", ")}` });
  return issues;
}

/** Keeps only the issues that last: Claude Code rewrites its session files while it runs, so one read can
 *  catch a file half written. An issue counts once it has been seen for `grace` seconds in a row. */
export class FormatWatch {
  private since = new Map<string, number>();

  constructor(public grace: number) {}

  update(issues: FormatIssue[], now: number): string[] {
    const kinds = new Set(issues.map((i) => i.kind));
    for (const kind of [...this.since.keys()]) if (!kinds.has(kind as FormatIssue["kind"])) this.since.delete(kind);
    for (const { kind } of issues) if (!this.since.has(kind)) this.since.set(kind, now);
    return issues.filter((i) => now - (this.since.get(i.kind) ?? now) >= this.grace).map((i) => i.text);
  }
}

export function warningText(issues: string[], version: string): string {
  const who = version ? `Claude Code ${version}` : "This Claude Code version";
  return `${who} may have changed its file format (${issues.join("; ")}). The dashboard may be incomplete — `
    + "please report it at https://github.com/onderakbulutV/terminall/issues";
}
