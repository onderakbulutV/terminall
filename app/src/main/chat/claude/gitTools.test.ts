import { describe, expect, it } from "vitest";
import type { GitRepoRow } from "@shared/git";
import type { PullDetail, PullRow } from "@shared/github";
import type { QueryKind } from "@shared/queries";
import { gitToolWork, repoFor, toolLabel, type Ask } from "./gitTools";

const repo = (p: Partial<GitRepoRow>): GitRepoRow => ({
  id: "r1", name: "api", root: "/u/api", path: "~/api", branch: "main", upstream: "origin/main", ahead: 1, behind: 0,
  github: "acme/api", origin: true, files: [{ path: "src/a.ts", old: null, badge: "M", adds: "2", dels: "1", staged: false, unstaged: true }], more: 0, ...p,
});
const pull: PullRow = { number: 7, title: "Add a thing", author: "octo", head: "thing", base: "main", state: "open", draft: false,
  updated: "2026-12-14T10:00:00Z", merged: null, additions: 5, deletions: 1, review: "approved", checks: "passing" };

/** A dashboard that answers from `answers` and records what it was asked. */
function fakeAsk(answers: Partial<Record<QueryKind, unknown>>): { ask: Ask; asked: [string, unknown][] } {
  const asked: [string, unknown][] = [];
  const ask = (async (kind: QueryKind, args: unknown) => {
    asked.push([kind, args]);
    return kind in answers ? { ok: true, result: answers[kind] } : { ok: false, error: `no ${kind}` };
  }) as Ask;
  return { ask, asked };
}

describe("a Claude chat's Git tools", () => {
  it("work in the deepest repository holding the chat's folder", async () => {
    const { ask } = fakeAsk({ gitRepos: { repos: [repo({ id: "outer", root: "/u" }), repo({ id: "inner", root: "/u/api" })] } });
    expect((await repoFor(ask, "/u/api/src")).id).toBe("inner");
    await expect(repoFor(ask, "/elsewhere")).rejects.toThrow("isn't in a repository terminALL knows");
  });

  it("tell the branch, its upstream and the changes", async () => {
    const { ask } = fakeAsk({ gitRepos: { repos: [repo({})] } });
    expect(await gitToolWork(ask, "/u/api").git_status()).toBe(
      "api (~/api) on main, tracking origin/main (1 ahead).\nGitHub: acme/api.\n1 uncommitted changes:\n  M src/a.ts +2 −1");
  });

  it("say so when the user hasn't let the repository use GitHub, and ask GitHub nothing else", async () => {
    const { ask, asked } = fakeAsk({ gitRepos: { repos: [repo({})] }, githubPulls: { allowed: false, slug: "acme/api", open: [], merged: [] } });
    const work = gitToolWork(ask, "/u/api");
    await expect(work.github_pull_requests()).rejects.toThrow("hasn't let terminALL use GitHub for api");
    await expect(work.github_merge({ number: 7 })).rejects.toThrow("hasn't let terminALL use GitHub");
    expect(asked.map(([k]) => k)).not.toContain("githubMerge");
  });

  it("list, read and merge pull requests through the Git panel's queries", async () => {
    const detail: PullDetail = { ...pull, body: "Why", url: "https://github.com/acme/api/pull/7", mergeable: "yes", blocked: "",
      files: [{ path: "a.ts", additions: 5, deletions: 1 }], checkList: [{ name: "test", state: "passing" }] };
    const { ask, asked } = fakeAsk({
      gitRepos: { repos: [repo({})] }, githubPulls: { allowed: true, slug: "acme/api", open: [pull], merged: [] },
      githubPull: detail, githubMerge: { merged: true },
    });
    const work = gitToolWork(ask, "/u/api");
    expect(await work.github_pull_requests()).toContain("#7 Add a thing (thing → main, by octo, +5 −1) — checks passing, approved");
    expect(await work.github_pull_request({ number: 7 })).toContain("Checks: test passing");
    expect(await work.github_merge({ number: 7, method: "squash" })).toBe("Merged #7 in acme/api (squash).");
    expect(asked.at(-1)).toEqual(["githubMerge", { repo: "r1", number: 7, method: "squash" }]);
    await expect(work.github_merge({ number: 7, method: "force" })).rejects.toThrow("merge, squash or rebase");
    await expect(work.github_pull_request({ number: -1 })).rejects.toThrow("number");
  });

  it("name the tools on permission cards by what they do", () => {
    expect(toolLabel("mcp__terminall__github_merge")).toBe("Merge a pull request");
    expect(toolLabel("mcp__other__do_it")).toBe("do_it (other)");
    expect(toolLabel("Bash")).toBe("Bash");
  });
});
