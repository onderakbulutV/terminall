import { describe, expect, it } from "vitest";
import type { CliResult, RunCli } from "../agent/cli";
import { demoGitHub } from "./demo";
import { branchRules, checksSummary, ghClient, ghProblem, pullDetail, pullRow } from "./gh";
import { GitHubService } from "./service";

const RAW = {
  number: 7, title: "Add a thing", author: { login: "octo" }, headRefName: "thing", baseRefName: "main", state: "OPEN",
  isDraft: false, updatedAt: "2026-12-14T10:00:00Z", mergedAt: null, additions: 5, deletions: 1, reviewDecision: "APPROVED",
  statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" }],
};

/** A runner that answers each gh call from `answers` (by its subcommand) and records the calls. */
function fakeRun(answers: Record<string, CliResult>): { run: RunCli; calls: string[][] } {
  const calls: string[][] = [];
  const run: RunCli = async (args) => {
    calls.push(args);
    return answers[`${args[1]} ${args[2]}`] ?? { code: 1, stdout: "", stderr: "unexpected call" };
  };
  return { run, calls };
}

const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: "" });

describe("GitHub through gh", () => {
  it("reads a pull request row", () => {
    expect(pullRow(RAW)).toEqual({
      number: 7, title: "Add a thing", author: "octo", head: "thing", base: "main", state: "open", draft: false,
      updated: "2026-12-14T10:00:00Z", merged: null, additions: 5, deletions: 1, review: "approved", checks: "passing",
    });
    expect(pullRow({ title: "no number" })).toBeNull();
  });

  it("sums the checks up: a failure wins, then one still running", () => {
    expect(checksSummary([])).toBe("none");
    expect(checksSummary([{ conclusion: "SUCCESS" }, { state: "PENDING" }])).toBe("pending");
    expect(checksSummary([{ conclusion: "SUCCESS" }, { state: "ERROR" }, { status: "IN_PROGRESS", conclusion: "" }])).toBe("failing");
    expect(checksSummary([{ conclusion: "SKIPPED" }, { state: "SUCCESS" }])).toBe("passing");
  });

  it("reads a pull request's details and why it can't be merged", () => {
    const d = pullDetail({ ...RAW, body: "Why", url: "https://github.com/a/b/pull/7", mergeable: "CONFLICTING", mergeStateStatus: "DIRTY",
      files: [{ path: "a.ts", additions: 5, deletions: 1 }] });
    expect(d).toMatchObject({ mergeable: "no", blocked: "It has conflicts with its base branch.", body: "Why",
      files: [{ path: "a.ts", additions: 5, deletions: 1 }], checkList: [{ name: "test", state: "passing" }] });
  });

  it("words gh's failures plainly", () => {
    expect(ghProblem(127, "")).toMatch(/isn't installed/);
    expect(ghProblem(4, "To get started with GitHub CLI, please run:  gh auth login")).toMatch(/isn't signed in/);
    expect(ghProblem(124, "")).toMatch(/in time/);
    expect(ghProblem(1, "GraphQL: Could not resolve to a Repository with the name 'a/b'.")).toMatch(/doesn't know this repository/);
    expect(ghProblem(1, "error: something broke\nmore")).toBe("GitHub CLI: something broke");
  });

  it("names the repository in every call and reads the answers", async () => {
    const { run, calls } = fakeRun({ "pr list": ok(JSON.stringify([RAW])), "api user": ok("octo\n") });
    const client = ghClient("/opt/fake/gh", run, "/");
    expect((await client.pulls("acme/api", "open")).map((p) => p.number)).toEqual([7]);
    expect(calls[0].slice(0, 6)).toEqual(["/opt/fake/gh", "pr", "list", "-R", "acme/api", "--state"]);
    expect(await client.status()).toEqual({ cli: true, account: "octo", problem: "" });
    await expect(client.pulls("acme/api; rm -rf /", "open")).rejects.toThrow("isn't a GitHub repository");
  });

  it("merges the way it is asked, and only one of the three ways", async () => {
    const { run, calls } = fakeRun({ "pr merge": ok("") });
    const client = ghClient("/opt/fake/gh", run, "/");
    await client.merge("acme/api", 7, "squash");
    expect(calls[0]).toEqual(["/opt/fake/gh", "pr", "merge", "7", "-R", "acme/api", "--squash"]);
    await expect(client.merge("acme/api", 7, "admin" as never)).rejects.toThrow("isn't a way to merge");
    expect(calls.length).toBe(1);
  });

  it("merges only at the commit it was given, and takes a draft out of draft", async () => {
    const { run, calls } = fakeRun({ "pr merge": ok(""), "pr ready": ok("") });
    const client = ghClient("/opt/fake/gh", run, "/");
    const sha = "c".repeat(40);
    await client.merge("acme/api", 7, "rebase", sha);
    expect(calls[0]).toEqual(["/opt/fake/gh", "pr", "merge", "7", "-R", "acme/api", "--rebase", "--match-head-commit", sha]);
    await expect(client.merge("acme/api", 7, "rebase", "main; rm")).rejects.toThrow("isn't a commit");
    await client.ready("acme/api", 7);
    expect(calls[1]).toEqual(["/opt/fake/gh", "pr", "ready", "7", "-R", "acme/api"]);
  });

  it("reads the rules on a branch into what a pull request needs", async () => {
    const raw = [
      { type: "deletion" },
      { type: "pull_request", parameters: { required_approving_review_count: 0, allowed_merge_methods: ["merge", "squash", "rebase"] } },
      { type: "pull_request", parameters: { required_approving_review_count: 1, allowed_merge_methods: ["squash", "rebase"] } },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "test" }, { context: "build" }, { context: "test" }] } },
    ];
    expect(branchRules(raw)).toEqual({ pullRequests: true, approvals: 1, methods: ["squash", "rebase"], checks: ["test", "build"] });
    expect(branchRules([])).toEqual({ pullRequests: false, approvals: 0, methods: [], checks: [] });
    const { run, calls } = fakeRun({ "api repos/acme/api/rules/branches/feature%2Fx": ok("[]") });
    await ghClient("/opt/fake/gh", run, "/").rules("acme/api", "feature/x");
    expect(calls[0]).toEqual(["/opt/fake/gh", "api", "repos/acme/api/rules/branches/feature%2Fx"]);
  });

  it("says gh is missing or signed out", async () => {
    expect((await ghClient(null, fakeRun({}).run, "/").status()).cli).toBe(false);
    const signedOut = ghClient("/opt/fake/gh", fakeRun({ "api user": { code: 4, stdout: "", stderr: "run gh auth login" } }).run, "/");
    expect(await signedOut.status()).toMatchObject({ cli: true, account: null, problem: expect.stringMatching(/signed in/) });
  });
});

describe("GitHub for source control", () => {
  it("asks GitHub about a repository on it, and keeps the answer a little while", async () => {
    const repos = new Map([["r1", { root: "/u/api", github: "acme/acme-api" }], ["r2", { root: "/u/local", github: null }]]);
    const { run, calls } = fakeRun({ "pr list": ok("[]") });
    const service = new GitHubService((id) => repos.get(id) ?? null, ghClient("/opt/fake/gh", run, "/"));
    expect(await service.pulls("r2")).toEqual({ slug: null, open: [], merged: [] });
    await expect(service.pull("r2", 1)).rejects.toThrow("isn't on GitHub");
    expect(calls).toEqual([]);
    expect(await service.pulls("r1")).toEqual({ slug: "acme/acme-api", open: [], merged: [] });
    expect(calls.length).toBe(2);
    await service.pulls("r1");
    expect(calls.length).toBe(2);                  // kept for a while
    await service.pulls("r1", true);
    expect(calls.length).toBe(4);                  // unless asked fresh
    await expect(service.pulls("gone")).rejects.toThrow("isn't in the Git panel");
  });

  it("shows the demo's made-up pull requests", async () => {
    const demo = demoGitHub(() => Date.parse("2026-12-14T12:00:00Z"));
    expect((await demo.pulls("acme/acme-api", "open")).map((p) => p.number)).toEqual([42, 41]);
    expect((await demo.pulls("acme/acme-api", "merged")).map((p) => p.number)).toEqual([39]);
    expect(await demo.diff("acme/acme-api", 42)).toContain("LIMIT_PER_MINUTE");
  });
});
