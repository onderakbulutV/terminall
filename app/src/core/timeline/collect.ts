// Gathering everything a timeline shows: its entries, the sessions whose history is missing, and notes.
import { shortPath } from "@shared/format";
import type { Session } from "../claude/session";
import { commandEntries } from "./commandEntries";
import { AGENT_LABEL, type Entry } from "./entry";
import { flowEntries, type RowNames } from "./flowEntries";
import { RecordedRuns } from "./recordedRuns";
import { sessionEntries } from "./sessionEntries";
import { findTerminal, isTerminalKey, TERM_PREFIX, type TimelineSource } from "./source";

const HOUR = 3600;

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

export interface Collected {
  title: string;
  scope: "row" | "all";
  meta: TimelineMeta | null;
  hours: number;
  entries: Entry[];
  missing: MissingHistory[];
  notes: string[];
  now: number;
}

const label = (s: Session) => AGENT_LABEL[s.agent] ?? s.agent;

/** Hours as Python's "%g" writes them: 0.5, 24, 1.25. */
const hoursText = (h: number) => String(Number(h.toPrecision(6)));

/** Open sessions whose history can't be shown, and why. */
export function missingHistory(sessions: Session[]): MissingHistory[] {
  return sessions.filter((s) => s.live && !s.main).map((s) => ({
    key: s.sid, session: s.name, provider: label(s),
    reason: s.agent === "codex"
      ? "terminALL couldn't tell which Codex thread this window is running (another codex in the same folder, or no " +
        "message sent yet). Its history appears once it is linked; /focus shows the window."
      : "this session hasn't written a transcript yet (no message sent).",
  }));
}

/** The provider and project of every session and terminal row. */
function rowNames(source: TimelineSource, projects: Map<string, string>): RowNames {
  const names: RowNames = new Map();
  for (const s of source.sessions) names.set(s.sid, { provider: label(s), project: projects.get(s.sid) ?? "" });
  for (const t of source.terminals) names.set(TERM_PREFIX + t.tty, { provider: "Terminal", project: source.projectOf(t.cwd) });
  return names;
}

/** Notes for a terminal row: terminals have no transcript. */
function terminalNotes(source: TimelineSource, key: string): string[] {
  if ([...source.shellLive.values()].includes(key.slice(TERM_PREFIX.length))) {
    return ["Terminals have no transcript: this shows the commands zsh recorded in this terminal (with their folder, " +
      "duration and exit status) and what terminALL sent."];
  }
  const notes = ["Terminals have no transcript: this shows what terminALL saw since it started — commands starting " +
    "and finishing, and what it sent."];
  if (source.shellHistoryEnabled) {
    notes.push("Only polling data for this terminal: its shell doesn't record commands through terminALL's zsh " +
      "integration, so exit statuses aren't available.");
  }
  return notes;
}

/** A note for the all-sessions timeline when some terminals don't record their commands. */
function pollingNote(source: TimelineSource): string[] {
  if (!source.shellHistoryEnabled) return [];
  const recorded = new Set(source.shellLive.values());
  const polled = source.terminals.filter((t) => !recorded.has(t.tty)).length;
  if (!polled) return [];
  return [`${polled} terminal${polled !== 1 ? "s" : ""} with only polling data (no zsh integration): their commands ` +
    "show as started and finished, without exit statuses."];
}

/** The notes known before the entries are gathered. */
function firstNotes(source: TimelineSource, key: string | null, scope: Session | null): string[] {
  if (!key) return pollingNote(source);
  if (scope || !isTerminalKey(key)) return [];
  return terminalNotes(source, key);
}

function sessionMeta(source: TimelineSource, s: Session, project: string): TimelineMeta {
  return { provider: label(s), session: s.name, status: s.activity(source.now).status, project,
    folder: s.cwd ? shortPath(s.cwd, source.home) : "", model: s.model || "" };
}

function terminalMeta(source: TimelineSource, key: string): { title: string; meta: TimelineMeta } {
  const t = findTerminal(source, key);
  return {
    title: t ? `Timeline · ⌨ ${t.label}` : "Timeline · terminal",
    meta: { provider: "Terminal", session: t?.label ?? "", status: t ? (t.idle ? "idle" : "running") : "",
      project: t ? source.projectOf(t.cwd) : "", folder: t?.cwd ? shortPath(t.cwd, source.home) : "", model: "" },
  };
}

/** Everything the timeline of one row (`key`) or of everything (null) needs, as plain values. */
export function collect(source: TimelineSource, key: string | null): Collected {
  const since = source.now - source.recentHours * HOUR;
  const projects = new Map(source.sessions.map((s) => [s.sid, source.projectOf(s.cwd)]));
  const scope = key ? source.sessions.find((s) => s.sid === key) ?? null : null;
  const sessions = key ? (scope ? [scope] : []) : source.sessions;
  const notes = firstNotes(source, key, scope);

  const entries: Entry[] = sessions.flatMap((s) => sessionEntries(s, projects.get(s.sid) ?? "", since));
  const recorded = source.shellCommands.length ? new RecordedRuns(source.shellCommands, source.now, source.terminalRescan) : null;
  entries.push(...flowEntries(source.flow, key, since, rowNames(source, projects), recorded));
  if (!scope) entries.push(...commandEntries(source, key, since));     // every session, or a terminal row

  if (scope?.main && !entries.some((e) => e.key === scope.sid && e.kind !== "status" && e.kind !== "sent")) {
    notes.push(`No recorded activity from ${scope.name} in the last ${hoursText(source.recentHours)} h.`);
  }
  let title = "Timeline · all sessions";
  let meta: TimelineMeta | null = null;
  if (scope) {
    title = `Timeline · ${scope.name}`;
    meta = sessionMeta(source, scope, projects.get(scope.sid) ?? "");
  } else if (isTerminalKey(key)) {
    ({ title, meta } = terminalMeta(source, key));
  }
  return { title, scope: key ? "row" : "all", meta, hours: source.recentHours, entries,
    missing: missingHistory(sessions), notes, now: source.now };
}
