// The daily report: a Markdown summary of one day's work. Per session what was asked, what it cost
// (API-equivalent) and which files it edited, plus the day's commits in the repos those sessions used.
// Read the transcripts with `trim: false` so the whole day counts, not only what the dashboard keeps.
import { fmtTok, oneLine, shortPath } from "@shared/format";
import type { Session } from "../claude/session";
import { hm, longDate } from "../timeline/localTime";
import { dirsIn, earliest, editedFiles, latest, promptsIn, replyTimes } from "./period";
import { askedLines, baseName, commitLine, MAX_FILES, money, plural, type Commit } from "./text";

/** Sessions with replies in the period, earliest first. */
export function active(sessions: Session[], start: number, end: number): Session[] {
  return sessions.filter((s) => replyTimes(s, start, end).length)
    .sort((a, b) => firstReply(a, start, end) - firstReply(b, start, end));
}

export function firstReply(s: Session, start: number, end: number): number {
  return earliest(replyTimes(s, start, end));
}

/** Git repos of the sessions active that day: their folder, and folders their tools touched. */
export function reposUsed(sessions: Session[], start: number, end: number, gitRoot: (dir: string) => string | null): string[] {
  const roots = new Set<string>();
  for (const s of active(sessions, start, end)) {
    for (const dir of [s.cwd, ...dirsIn(s, start, end)]) {
      const root = dir ? gitRoot(dir) : null;
      if (root) roots.add(root);
    }
  }
  return [...roots].sort();
}

interface Section {
  lines: string[];
  cost: number;
  output: number;
  prompts: number;
  files: string[];
}

function sessionSection(s: Session, start: number, end: number, home: string): Section {
  const { cost, output } = s.totals(start, end);
  const prompts = promptsIn(s, start, end);
  const files = editedFiles(s, start, end);
  const replies = replyTimes(s, start, end);
  const began = earliest([...replies, ...prompts.map((e) => e.ts)]);
  const lines = [`## ${s.name}`, "",
    `\`${shortPath(s.cwd, home) || "-"}\` · ${s.model || "-"} · ${hm(began)}–${hm(latest(replies))}` +
    ` · ${fmtTok(output)} output tokens · ≈$${money(cost)} · ${plural(prompts.length, "prompt")}`, ""];
  if (s.title && s.title !== s.name) lines.push(`_${oneLine(s.title, 120)}_`, "");
  if (prompts.length) lines.push("**Asked**", ...askedLines(prompts), "");
  if (files.length) {
    lines.push(`**Files edited (${files.length})**`, ...files.slice(0, MAX_FILES).map((p) => `- \`${shortPath(p, home, s.cwd)}\``));
    if (files.length > MAX_FILES) lines.push(`- … and ${files.length - MAX_FILES} more`);
    lines.push("");
  }
  return { lines, cost, output, prompts: prompts.length, files };
}

function commitSections(commits: Map<string, Commit[]>, home: string): string[] {
  if (!commits.size) return [];
  const lines = ["## Commits", ""];
  for (const root of [...commits.keys()].sort()) {
    lines.push(`### ${baseName(root)} (\`${shortPath(root, home)}\`)`, "");
    lines.push(...commits.get(root)!.map((c) => commitLine(c, c.claude ? "✦ " : "")), "");
  }
  return lines;
}

/** The day's report as Markdown. `commits`: repo root -> that day's commits (repos without any left out). */
export function renderReport(sessions: Session[], start: number, end: number, commits: Map<string, Commit[]>,
  home: string): string {
  const work = active(sessions, start, end);
  const lines = [`# terminALL report — ${longDate(start)}`, ""];
  if (!work.length && !commits.size) {
    lines.push("No Claude Code activity on this day.");
    return lines.join("\n");
  }
  const sections = work.map((s) => sessionSection(s, start, end, home));
  const sum = (pick: (x: Section) => number) => sections.reduce((n, x) => n + pick(x), 0);
  const files = new Set(sections.flatMap((x) => x.files));
  const nCommits = [...commits.values()].reduce((n, cs) => n + cs.length, 0);
  lines.push(`**${plural(work.length, "session")}** · ${fmtTok(sum((x) => x.output))} output tokens · ` +
    `≈$${money(sum((x) => x.cost))} API-equivalent · ${plural(sum((x) => x.prompts), "prompt")} · ` +
    `${plural(files.size, "file")} edited · ${plural(nCommits, "commit")}`, "");
  lines.push(...sections.flatMap((x) => x.lines), ...commitSections(commits, home));
  lines.push("_$ values are API-equivalent estimates; a Max plan has no per-token charge. ✦ = Claude co-authored._");
  return lines.join("\n");
}
