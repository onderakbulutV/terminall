// The project report: one day's work on one repository by Claude Code and Codex. What was asked, what
// failed, which files changed, the commits (each once), and the agents' steps still open now.
import { fmtTok, oneLine, shortPath } from "@shared/format";
import type { Session } from "../claude/session";
import { hm, longDate } from "../timeline/localTime";
import { dirsIn, earliest, editedFiles, failuresIn, promptsIn, replyTimes } from "./period";
import { askedLines, commitLine, MAX_FILES, money, plural, type Commit } from "./text";

export const MAX_FAILURES = 20;

const LABEL: Record<string, string> = { claude: "Claude Code", codex: "Codex" };

/** An agent's step for the project that isn't delivered yet. */
export interface PendingCard {
  step?: number;
  state: string;
  goal: string;
  target?: string;
}

const inside = (dir: string, root: string) => dir === root || dir.startsWith(root.replace(/\/+$/, "") + "/");

/** Does the session work in the repository at `root` (its folder or one below it)? */
export function inProject(s: Session, root: string, gitRoot: (dir: string) => string | null): boolean {
  return Boolean(s.cwd) && (gitRoot(s.cwd) === root || inside(s.cwd, root));
}

/** Did the session's tools work in the repository during the period (a session started in a parent
 *  folder that edits the project, say)? */
export function touched(s: Session, root: string, start: number, end: number): boolean {
  return dirsIn(s, start, end).some((dir) => inside(dir, root));
}

/** Any reply, prompt or tool call in the period (Codex sessions record no per-message cost). */
export function busyIn(s: Session, start: number, end: number): boolean {
  return replyTimes(s, start, end).length > 0 || eventTimes(s, start, end).length > 0;
}

function eventTimes(s: Session, start: number, end: number): number[] {
  return s.transcripts.flatMap((t) => t.events).map((e) => e.ts).filter((ts) => start <= ts && ts < end);
}

/** One line per repository and hash, however many times a commit was seen; oldest first. */
export function dedupeCommits(commits: Map<string, Commit[]>): Map<string, Commit[]> {
  const out = new Map<string, Commit[]>();
  for (const [root, cs] of commits) {
    const byHash = new Map<string, Commit>();
    for (const c of [...cs].sort((a, b) => a.ts - b.ts)) if (!byHash.has(c.hash)) byHash.set(c.hash, c);
    out.set(root, [...byHash.values()]);
  }
  return out;
}

function usageLines(work: Session[], start: number, end: number): string[] {
  const lines: string[] = [];
  for (const agent of ["claude", "codex"]) {
    const mine = work.filter((s) => s.agent === agent);
    if (!mine.length) continue;
    const totals = mine.map((s) => s.totals(start, end));
    const cost = totals.reduce((n, t) => n + t.cost, 0);
    const output = totals.reduce((n, t) => n + t.output, 0);
    const extra = agent === "claude" ? ` · ≈$${money(cost)} API-equivalent` : " · counts toward your Codex plan";
    lines.push(`- **${LABEL[agent]}**: ${plural(mine.length, "session")} · ${fmtTok(output)} output tokens${extra}`);
  }
  return lines.length ? ["## Usage", "", ...lines, ""] : [];
}

function sessionLines(s: Session, root: string, start: number, end: number, home: string, outside: Set<string>): string[] {
  const where = outside.has(s.sid) ? ", from a folder above it" : "";
  const lines = [`## ${s.name} (${LABEL[s.agent] ?? s.agent}${where})`, ""];
  const prompts = promptsIn(s, start, end);
  if (prompts.length) lines.push("**Asked**", ...askedLines(prompts), "");
  const changed = editedFiles(s, start, end);
  if (changed.length) {
    lines.push(`**Files changed (${changed.length})**`, ...changed.slice(0, MAX_FILES).map((p) => `- \`${shortPath(p, home, root)}\``), "");
  }
  return lines;
}

function failureLines(work: Session[], start: number, end: number): string[] {
  const failures = work.flatMap((s) => failuresIn(s, start, end).map((e) => ({ name: s.name, e })))
    .sort((a, b) => a.e.ts - b.e.ts);
  if (!failures.length) return [];
  return [`## Failures (${failures.length})`, "",
    ...failures.slice(0, MAX_FAILURES).map(({ name, e }) => `- ${hm(e.ts)} ${name} · ${e.tool} ${oneLine(e.text, 100)}`), ""];
}

function pendingLines(pending: PendingCard[], now: number): string[] {
  if (!pending.length) return [];
  return [`## Agents' steps still open (now, ${hm(now)} — not part of that day)`, "",
    ...pending.map((p) => `- ${p.step ? `round ${p.step} · ` : ""}${p.state} · ${oneLine(p.goal, 120)}` +
      (p.target ? ` → ${p.target}` : "")), ""];
}

export interface ProjectReportInput {
  project: string;
  root: string;
  sessions: Session[];
  start: number;
  end: number;
  commits: Commit[];
  pending: PendingCard[];
  /** Sessions started in a folder above the project. */
  outside?: Set<string>;
  home: string;
  now: number;
}

/** The project report as Markdown. */
export function renderProjectReport(r: ProjectReportInput): string {
  const { start, end } = r;
  const firstEvent = (s: Session) => earliest([...eventTimes(s, start, end), end]);
  const work = r.sessions.filter((s) => busyIn(s, start, end)).sort((a, b) => firstEvent(a) - firstEvent(b));
  const lines = [`# terminALL report — ${r.project} — ${longDate(start)}`, "", `\`${shortPath(r.root, r.home)}\``, ""];
  lines.push(...usageLines(work, start, end));
  lines.push(...work.flatMap((s) => sessionLines(s, r.root, start, end, r.home, r.outside ?? new Set())));
  lines.push(...failureLines(work, start, end));
  if (r.commits.length) lines.push(`## Commits (${r.commits.length})`, "", ...r.commits.map((c) => commitLine(c)), "");
  lines.push(...pendingLines(r.pending, r.now));
  if (!work.length && !r.commits.length && !r.pending.length) {
    lines.push(`No Claude Code or Codex activity in ${r.project} on this day.`);
  }
  lines.push("_Claude Code $ values are API-equivalent estimates; Codex usage is shown in tokens._");
  return lines.join("\n");
}
