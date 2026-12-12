// Recent commits, read-only: across the repositories the sessions work in, and in one repository over a time span.
import { basename } from "node:path";
import { runGit } from "./run";

const MAX_REPOS = 25;
const UNPUSHED_LIMIT = "300";

export interface Commit {
  hash: string;
  ts: number;              // commit time, seconds since the epoch
  author: string;
  subject: string;
  claude: boolean;         // made with Claude Code (its trailer or footer is in the message)
}

export interface RepoCommit extends Commit {
  tags: string[];
  unpushed: boolean;       // on a local branch but on no remote
  repo: string;            // the repository folder's name
  root: string;
  owner: string;           // the session working in it ("" when unknown)
}

export interface RecentCommitsOptions {
  days?: number;
  perRepo?: number;
  limit?: number;
}

/** Recent commits on every branch, remote and tag of each repository (root -> owning session's name), newest first. */
export function recentCommits(repos: Map<string, string>, options: RecentCommitsOptions = {}): RepoCommit[] {
  const { days = 7, perRepo = 15, limit = 60 } = options;
  const out: RepoCommit[] = [];
  for (const [root, owner] of [...repos].slice(0, MAX_REPOS)) {
    const log = runGit(root, "log", "--branches", "--remotes", "--tags", "--date-order", `-n${perRepo}`,
      `--since=${days} days ago`, "--format=%H%x1f%ct%x1f%an%x1f%D%x1f%s%x1f%b%x1e");
    if (!log.trim()) continue;
    const unpushed = unpushedHashes(root);
    for (const f of records(log, 6)) {
      const [hash, ct, author, refs, subject, body] = f;
      const tags = refs.split(",").map((r) => r.trim()).filter((r) => r.startsWith("tag: ")).map((r) => r.slice(5));
      out.push({ hash, ts: Number(ct) || 0, author, tags, subject, claude: madeWithClaude(body),
        unpushed: unpushed.has(hash), repo: basename(root), root, owner });
    }
  }
  out.sort((a, b) => b.ts - a.ts);
  return out.slice(0, limit);
}

/** Commits on local branches made between two times (seconds), oldest first. */
export function commitsBetween(root: string, since: number, until: number): Commit[] {
  const log = runGit(root, "log", "--branches", "--reverse", `--since=${localTime(since)}`, `--until=${localTime(until)}`,
    "--format=%H%x1f%ct%x1f%an%x1f%s%x1f%b%x1e");
  return records(log, 5).map(([hash, ct, author, subject, body]) =>
    ({ hash, ts: Number(ct) || 0, author, subject, claude: madeWithClaude(body) }));
}

/** Commits on local branches that no remote has (none when the repository has no remote). */
function unpushedHashes(root: string): Set<string> {
  if (!runGit(root, "remote").trim()) return new Set();
  return new Set(runGit(root, "rev-list", "--branches", "--not", "--remotes", "-n", UNPUSHED_LIMIT).split(/\s+/).filter(Boolean));
}

/** The fields of each record of a `git log` written with \x1f between fields and \x1e after each record. */
function records(log: string, fields: number): string[][] {
  return log.split("\x1e")
    .map((rec) => rec.replace(/^\n+|\n+$/g, "").split("\x1f"))
    .filter((f) => f.length >= fields);
}

function madeWithClaude(body: string): boolean {
  const low = body.toLowerCase();
  return low.includes("co-authored-by: claude") || low.includes("generated with [claude code]");
}

/** A time as git reads it, in local time: "2026-01-31 09:05:00". */
function localTime(ts: number): string {
  const d = new Date(ts * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}
