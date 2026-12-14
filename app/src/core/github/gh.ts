// GitHub through the user's own GitHub CLI (gh): its sign-in, a repository's pull requests, one pull request and
// its diff. Every call names the repository ("-R owner/name"), so it never depends on a folder, and runs with a
// time limit. The runner is injected: tests and the demo never start gh.
import { MERGE_METHODS, type ChecksState, type GitHubStatus, type MergeMethod, type NewPull, type PullCheck, type PullDetail, type PullRow } from "@shared/github";
import type { RunCli } from "../agent/cli";
import { isObject } from "../json";

/** What the Git panel asks of GitHub. */
export interface GitHubClient {
  status(): Promise<GitHubStatus>;
  pulls(slug: string, state: "open" | "merged"): Promise<PullRow[]>;
  pull(slug: string, number: number): Promise<PullDetail>;
  /** The pull request's changes as one unified diff. */
  diff(slug: string, number: number): Promise<string>;
  /** Merges an open pull request on GitHub (never past branch protection: no admin override). */
  merge(slug: string, number: number, method: MergeMethod): Promise<void>;
  /** Opens a pull request; its number. */
  create(slug: string, pull: NewPull): Promise<number>;
}

const SECONDS = 30;
const LISTED = 30;
const ROW_FIELDS = "number,title,author,headRefName,baseRefName,state,isDraft,updatedAt,mergedAt,additions,deletions,reviewDecision,statusCheckRollup";
const DETAIL_FIELDS = `${ROW_FIELDS},body,url,mergeable,mergeStateStatus,files`;

const SLUG = /^[\w.-]+\/[\w.-]+$/;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** One check, in one word, from a CheckRun ({status, conclusion}) or a StatusContext ({state}). */
export function checkState(c: Record<string, unknown>): PullCheck["state"] {
  const conclusion = text(c.conclusion).toUpperCase();
  const state = text(c.state).toUpperCase();
  if (conclusion === "SKIPPED" || conclusion === "NEUTRAL") return "skipped";
  if (["FAILURE", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(conclusion)) return "failing";
  if (["FAILURE", "ERROR"].includes(state)) return "failing";
  if (conclusion === "SUCCESS" || state === "SUCCESS") return "passing";
  return "pending";
}

/** All the checks in one word: failing if any fails, else pending if any runs, else passing. */
export function checksSummary(rollup: unknown): ChecksState {
  const checks = Array.isArray(rollup) ? rollup.filter(isObject).map(checkState) : [];
  if (!checks.length) return "none";
  if (checks.includes("failing")) return "failing";
  if (checks.includes("pending")) return "pending";
  return "passing";
}

const REVIEW: Record<string, string> = { APPROVED: "approved", CHANGES_REQUESTED: "changes requested", REVIEW_REQUIRED: "review required" };
const STATE: Record<string, PullRow["state"]> = { OPEN: "open", MERGED: "merged", CLOSED: "closed" };

export function pullRow(raw: unknown): PullRow | null {
  if (!isObject(raw) || typeof raw.number !== "number") return null;
  return {
    number: raw.number, title: text(raw.title), author: isObject(raw.author) ? text(raw.author.login) : "",
    head: text(raw.headRefName), base: text(raw.baseRefName), state: STATE[text(raw.state)] ?? "open", draft: raw.isDraft === true,
    updated: text(raw.updatedAt), merged: text(raw.mergedAt) || null, additions: count(raw.additions), deletions: count(raw.deletions),
    review: REVIEW[text(raw.reviewDecision)] ?? "", checks: checksSummary(raw.statusCheckRollup),
  };
}

const BLOCKED: Record<string, string> = {
  DIRTY: "It has conflicts with its base branch.",
  BEHIND: "Its branch is behind the base branch.",
  BLOCKED: "Branch protection blocks it: a review or a check is still needed.",
  DRAFT: "It is a draft.",
  UNSTABLE: "Some checks are failing.",
};

export function pullDetail(raw: unknown): PullDetail | null {
  const row = pullRow(raw);
  if (!row || !isObject(raw)) return null;
  const mergeable = text(raw.mergeable);
  const files = Array.isArray(raw.files) ? raw.files.filter(isObject) : [];
  const rollup = Array.isArray(raw.statusCheckRollup) ? raw.statusCheckRollup.filter(isObject) : [];
  return {
    ...row, body: text(raw.body), url: text(raw.url),
    mergeable: mergeable === "MERGEABLE" ? "yes" : mergeable === "CONFLICTING" ? "no" : "unknown",
    blocked: row.state === "open" ? (BLOCKED[text(raw.mergeStateStatus)] ?? "") : "",
    files: files.map((f) => ({ path: text(f.path), additions: count(f.additions), deletions: count(f.deletions) })),
    checkList: rollup.map((c) => ({ name: text(c.name) || text(c.context), state: checkState(c) })),
  };
}

/** gh's failure in plain words. */
export function ghProblem(code: number, stderr: string): string {
  if (code === 127) return "GitHub CLI (gh) isn't installed. Install it, then sign in with gh auth login.";
  if (code === 124) return "GitHub didn't answer in time. Try again.";
  if (/gh auth login|not logged in|authentication/i.test(stderr)) return "GitHub CLI isn't signed in. Run gh auth login in a terminal.";
  if (/could not resolve to a repository|not found/i.test(stderr)) return "GitHub doesn't know this repository, or your account can't see it.";
  const line = stderr.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line ? `GitHub CLI: ${line.replace(/^(gh|error|failed):\s*/i, "")}` : "GitHub CLI failed.";
}

/** The GitHub client over gh at `gh` (null: not installed), started with `run`. */
export function ghClient(gh: string | null, run: RunCli, cwd: string): GitHubClient {
  const call = async (args: string[]): Promise<string> => {
    if (!gh) throw new Error(ghProblem(127, ""));
    const result = await run([gh, ...args], cwd, SECONDS);
    if (result.code !== 0) throw new Error(ghProblem(result.code, result.stderr));
    return result.stdout;
  };
  const json = async (args: string[]): Promise<unknown> => JSON.parse(await call(args)) as unknown;
  const repo = (slug: string) => {
    if (!SLUG.test(slug)) throw new Error("That isn't a GitHub repository.");
    return ["-R", slug];
  };
  return {
    async status() {
      if (!gh) return { cli: false, account: null, problem: ghProblem(127, "") };
      try {
        return { cli: true, account: (await call(["api", "user", "--jq", ".login"])).trim() || null, problem: "" };
      } catch (e) {
        return { cli: true, account: null, problem: e instanceof Error ? e.message : String(e) };
      }
    },
    async pulls(slug, state) {
      const raw = await json(["pr", "list", ...repo(slug), "--state", state, "--limit", String(LISTED), "--json", ROW_FIELDS]);
      return Array.isArray(raw) ? raw.map(pullRow).filter((p): p is PullRow => p !== null) : [];
    },
    async pull(slug, number) {
      const detail = pullDetail(await json(["pr", "view", String(Math.trunc(number)), ...repo(slug), "--json", DETAIL_FIELDS]));
      if (!detail) throw new Error("GitHub sent a pull request terminALL can't read.");
      return detail;
    },
    diff: (slug, number) => call(["pr", "diff", String(Math.trunc(number)), ...repo(slug), "--color", "never"]),
    async create(slug, pull) {
      const out = await call(["pr", "create", ...repo(slug), "--head", pull.head, "--base", pull.base, "--title", pull.title,
        "--body", pull.body, ...(pull.draft ? ["--draft"] : [])]);
      const n = /\/pull\/(\d+)/.exec(out)?.[1];
      if (!n) throw new Error("GitHub opened the pull request but didn't say its number.");
      return Number(n);
    },
    async merge(slug, number, method) {
      if (!MERGE_METHODS.includes(method)) throw new Error("That isn't a way to merge.");
      await call(["pr", "merge", String(Math.trunc(number)), ...repo(slug), `--${method}`]);
    },
  };
}
