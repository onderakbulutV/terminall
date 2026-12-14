// What a Claude chat can do with Git and GitHub through terminALL, in the repository it works in: read the Git
// status, list the pull requests, read one and its diff, and merge one. They go through the same queries as the Git
// panel, so they keep its rules: GitHub is used only for a repository you allowed in the Git panel, and a merge is
// asked in the chat first, every time (the reading tools aren't).
import type { GitRepoRow } from "@shared/git";
import { MERGE_METHODS, type MergeMethod, type PullDetail, type PullRow } from "@shared/github";
import type { QueryArgs, QueryKind, QueryReply } from "@shared/queries";
import { isInside } from "@shared/workspaces";

/** How the tools reach the dashboard's thread. */
export type Ask = <K extends QueryKind>(kind: K, args: QueryArgs<K>) => Promise<QueryReply<K>>;

export const GIT_SERVER = "terminall";

/** The tools by name, with what a permission card or a tool line calls them. */
export const GIT_TOOLS = {
  git_status: "Read the Git status",
  github_pull_requests: "List pull requests",
  github_pull_request: "Read a pull request",
  github_pull_request_diff: "Read a pull request's diff",
  github_merge: "Merge a pull request",
} as const;

export type GitToolName = keyof typeof GIT_TOOLS;

/** The reading tools, which run without asking. */
export const READING_TOOLS: GitToolName[] = ["git_status", "github_pull_requests", "github_pull_request", "github_pull_request_diff"];

export const fullName = (tool: GitToolName): string => `mcp__${GIT_SERVER}__${tool}`;

/** How many diff lines a tool hands back. */
const DIFF_LINES = 3000;

async function result<K extends QueryKind>(ask: Ask, kind: K, args: QueryArgs<K>) {
  const reply = await ask(kind, args);
  if (!reply.ok) throw new Error(reply.error);
  return reply.result;
}

/** The repository holding `cwd` among the Git panel's (the deepest one, for a repository inside another). */
export async function repoFor(ask: Ask, cwd: string): Promise<GitRepoRow> {
  const { repos } = await result(ask, "gitRepos", {});
  const holding = repos.filter((r) => isInside(cwd, r.root)).sort((a, b) => b.root.length - a.root.length);
  if (!holding.length) throw new Error("This chat's folder isn't in a repository terminALL knows. Add its folder as a workspace.");
  return holding[0];
}

function pullText(p: PullRow): string {
  const notes = [p.draft ? "draft" : "", p.state === "open" ? `checks ${p.checks}` : "", p.state === "open" ? p.review : "",
    p.state === "merged" && p.merged ? `merged ${p.merged}` : ""].filter(Boolean);
  return `#${p.number} ${p.title} (${p.head} → ${p.base}, by ${p.author || "unknown"}, +${p.additions} −${p.deletions})${notes.length ? ` — ${notes.join(", ")}` : ""}`;
}

function detailText(p: PullDetail): string {
  return [
    pullText(p),
    `State: ${p.state}${p.state === "open" ? `; mergeable: ${p.mergeable}${p.blocked ? ` (${p.blocked})` : ""}` : ""}`,
    p.url ? `URL: ${p.url}` : "",
    p.checkList.length ? `Checks: ${p.checkList.map((c) => `${c.name} ${c.state}`).join(", ")}` : "",
    p.files.length ? `Files:\n${p.files.map((f) => `  ${f.path} +${f.additions} −${f.deletions}`).join("\n")}` : "",
    p.body.trim() ? `Description:\n${p.body.trim()}` : "",
  ].filter(Boolean).join("\n");
}

/** Each tool's work, given the chat's folder; each returns the text Claude reads. */
export function gitToolWork(ask: Ask, cwd: string) {
  const pullsOf = async () => {
    const repo = await repoFor(ask, cwd);
    if (!repo.github) throw new Error(`${repo.name} isn't on GitHub.`);
    const view = await result(ask, "githubPulls", { repo: repo.id, fresh: true });
    if (!view.allowed) throw new Error(`The user hasn't let terminALL use GitHub for ${repo.name}. They can allow it in the Git panel (Show pull requests from GitHub).`);
    return { repo, view };
  };
  const number = (n: unknown): number => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new Error("Give the pull request's number.");
    return n;
  };
  return {
    async git_status(): Promise<string> {
      const r = await repoFor(ask, cwd);
      const distance = [r.ahead ? `${r.ahead} ahead` : "", r.behind ? `${r.behind} behind` : ""].filter(Boolean).join(", ");
      const files = r.files.map((f) => `  ${f.badge} ${f.path}${f.adds ? ` +${f.adds}` : ""}${f.dels && f.dels !== "0" ? ` −${f.dels}` : ""}`);
      return [
        `${r.name} (${r.path}) on ${r.branch ?? "a detached HEAD"}${r.upstream ? `, tracking ${r.upstream}${distance ? ` (${distance})` : ""}` : ""}.`,
        r.github ? `GitHub: ${r.github}.` : "",
        files.length ? `${r.files.length + r.more} uncommitted changes:\n${files.join("\n")}${r.more ? `\n  … ${r.more} more` : ""}` : "No uncommitted changes.",
      ].filter(Boolean).join("\n");
    },
    async github_pull_requests(): Promise<string> {
      const { repo, view } = await pullsOf();
      return [
        `Open pull requests in ${repo.github}:`, ...(view.open.length ? view.open.map(pullText) : ["  none"]),
        "Recently merged:", ...(view.merged.length ? view.merged.slice(0, 10).map(pullText) : ["  none"]),
      ].join("\n");
    },
    async github_pull_request(args: { number: number }): Promise<string> {
      const { repo } = await pullsOf();
      return detailText(await result(ask, "githubPull", { repo: repo.id, number: number(args.number) }));
    },
    async github_pull_request_diff(args: { number: number }): Promise<string> {
      const { repo } = await pullsOf();
      const diff = await result(ask, "githubPullDiff", { repo: repo.id, number: number(args.number) });
      const lines = diff.lines.slice(0, DIFF_LINES).map((l) => l.text);
      const more = diff.more + Math.max(0, diff.lines.length - DIFF_LINES);
      return lines.join("\n") + (more ? `\n… ${more} more lines` : "");
    },
    async github_merge(args: { number: number; method?: string }): Promise<string> {
      const method = (args.method ?? "merge") as MergeMethod;
      if (!MERGE_METHODS.includes(method)) throw new Error("method is merge, squash or rebase.");
      const { repo } = await pullsOf();
      const n = number(args.number);
      await result(ask, "githubMerge", { repo: repo.id, number: n, method });
      return `Merged #${n} in ${repo.github} (${method}).`;
    },
  };
}

/** A permission card's or a tool line's name for a tool: ours by what it does, another server's as "tool (server)". */
export function toolLabel(tool: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (!m) return tool;
  if (m[1] === GIT_SERVER && m[2] in GIT_TOOLS) return GIT_TOOLS[m[2] as GitToolName];
  return `${m[2]} (${m[1]})`;
}
