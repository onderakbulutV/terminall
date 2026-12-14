// What the Git panel does to a repository when you ask: stage and unstage files, commit, switch to or create a
// branch, fetch, pull and push. Git runs with an argument vector, never asks for a password (a missing sign-in fails
// with a message instead), and stops at a time limit. The runner is injected: tests use real throwaway repositories.
import type { BranchList } from "@shared/git";
import { spawnGit, type Ran, type Runner } from "../worktrees/run";

/** Seconds for work on the disk, and for work that talks to the remote. */
const LOCAL = 20;
const NETWORK = 120;

/** A branch name git accepts (checked again by git itself). */
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock$)[A-Za-z0-9._\/-]{1,200}(?<![./])$/;

export function isBranchName(name: string): boolean {
  return BRANCH.test(name) && !name.startsWith("/");
}

/** Git's failure in plain words. */
export function gitProblem(ran: Pick<Ran, "err" | "out">, doing: string): string {
  const text = `${ran.err}\n${ran.out}`;
  if (/could not read Username|terminal prompts disabled|Authentication failed|Permission denied \(publickey\)/i.test(text)) {
    return `Git couldn't sign in to the remote while it tried to ${doing}. Connect GitHub in the Git panel, or set up your Git sign-in.`;
  }
  if (/\[rejected\].*\(fetch first\)|non-fast-forward|Updates were rejected/i.test(text)) {
    return "The remote has commits you don't have. Pull first, then push again.";
  }
  if (/Not possible to fast-forward|have diverged|divergent branches/i.test(text)) {
    return "Your branch and the remote have both moved on. Pull with a merge or a rebase in a terminal.";
  }
  if (/would be overwritten by (checkout|merge)|Please commit your changes or stash them/i.test(text)) {
    return "Your uncommitted changes would be overwritten. Commit or stash them first.";
  }
  if (/CONFLICT/.test(text)) return "There are conflicts. Resolve them, then commit.";
  if (/nothing to commit|no changes added to commit/i.test(text)) return "There is nothing staged to commit.";
  if (/does not appear to be a git repository|No configured push destination|no upstream|has no upstream/i.test(text)) {
    return "This repository has no remote to talk to.";
  }
  if (/Please tell me who you are|user\.email/i.test(text)) return "Git doesn't know your name and email yet. Set user.name and user.email in Git.";
  if (/already exists/i.test(text)) return "A branch with that name already exists.";
  const line = ran.err.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("hint:")) ?? "";
  return line ? `Couldn't ${doing}: ${line.replace(/^(fatal|error):\s*/i, "")}` : `Couldn't ${doing}.`;
}

/** Paths as git takes them: relative, inside the repository, after a "--". */
function paths(list: string[]): string[] {
  const clean = list.filter((p) => typeof p === "string" && p && !p.startsWith("/") && !p.split("/").includes(".."));
  if (!clean.length) throw new Error("No files to change.");
  return ["--", ...clean];
}

export class GitActions {
  constructor(private readonly run: Runner = spawnGit) {}

  private async git(root: string, args: string[], doing: string, timeout = LOCAL): Promise<string> {
    const ran = await this.run(args, root, timeout, true);
    if (ran.code !== 0) throw new Error(gitProblem(ran, doing));
    return ran.out;
  }

  async branches(root: string): Promise<BranchList> {
    const out = await this.git(root, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes/origin"], "list the branches");
    const current = (await this.run(["branch", "--show-current"], root, LOCAL)).out.trim() || null;
    const local: string[] = [];
    const remote: string[] = [];
    for (const ref of out.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (ref.startsWith("refs/heads/")) local.push(ref.slice("refs/heads/".length));
      else if (ref.startsWith("refs/remotes/origin/") && !ref.endsWith("/HEAD")) remote.push(ref.slice("refs/remotes/origin/".length));
    }
    const head = (await this.run(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], root, LOCAL)).out.trim().replace(/^origin\//, "");
    const base = head || (local.includes("main") || remote.includes("main") ? "main" : local.includes("master") ? "master" : current ?? "main");
    return {
      current,
      local: current ? [current, ...local.filter((b) => b !== current)] : local,
      remote: remote.filter((b) => !local.includes(b)),
      base,
    };
  }

  async stage(root: string, files: string[]): Promise<void> {
    await this.git(root, ["add", "-A", ...paths(files)], "stage the files");
  }

  async unstage(root: string, files: string[]): Promise<void> {
    await this.git(root, ["reset", "-q", "HEAD", ...paths(files)], "unstage the files");
  }

  /** Commits what is staged (everything, when `all`), with the summary and an optional description. */
  async commit(root: string, summary: string, description = "", all = false): Promise<string> {
    const title = summary.trim();
    if (!title) throw new Error("Write a commit message first.");
    if (all) await this.git(root, ["add", "-A"], "stage the changes");
    const message = description.trim() ? `${title}\n\n${description.trim()}` : title;
    await this.git(root, ["commit", "-q", "-m", message], "commit");
    return (await this.git(root, ["rev-parse", "--short", "HEAD"], "read the commit")).trim();
  }

  /** Switches to a branch: a local one, or a branch on origin (tracked under the same name). */
  async switchTo(root: string, branch: string): Promise<void> {
    if (!isBranchName(branch)) throw new Error("That isn't a branch name.");
    const local = (await this.run(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], root, LOCAL)).code === 0;
    await this.git(root, local ? ["switch", branch] : ["switch", "--track", `origin/${branch}`], `switch to ${branch}`);
  }

  /** Creates a branch from the current commit and switches to it (uncommitted changes come along). */
  async create(root: string, branch: string): Promise<void> {
    if (!isBranchName(branch)) throw new Error("That isn't a branch name: use letters, digits, -, _, . and /.");
    await this.git(root, ["switch", "-c", branch], `create ${branch}`);
  }

  async fetch(root: string): Promise<void> {
    await this.git(root, ["fetch", "--prune", "--quiet"], "fetch", NETWORK);
  }

  /** Brings in the upstream's commits when the branch can move forward to them (never a merge it didn't ask for). */
  async pull(root: string): Promise<void> {
    await this.git(root, ["pull", "--ff-only", "--quiet"], "pull", NETWORK);
  }

  /** Pushes the current branch; one with no upstream yet is pushed to origin and tracks it from then on. */
  async push(root: string): Promise<void> {
    const branch = (await this.run(["branch", "--show-current"], root, LOCAL)).out.trim();
    if (!branch) throw new Error("Switch to a branch before pushing (HEAD is detached).");
    const upstream = (await this.run(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], root, LOCAL)).code === 0;
    await this.git(root, upstream ? ["push", "--quiet"] : ["push", "--quiet", "--set-upstream", "origin", branch], "push", NETWORK);
  }
}
