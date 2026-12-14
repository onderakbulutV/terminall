// The source control view's decisions, without DOM: which repository it shows, how its changes split into staged and
// not, what the commit button says and does, the branch picker's choices, and a new pull request's first title.
import type { BranchList, GitFileRow, GitRepoRow } from "@shared/git";

/** The repository shown: the one chosen before while it is listed, else the first with changes, else the first. */
export function pickRepo(repos: GitRepoRow[], chosen: string | null): GitRepoRow | null {
  return repos.find((r) => r.id === chosen) ?? repos.find((r) => r.files.length > 0) ?? repos[0] ?? null;
}

/** The changes staged for the next commit, and those that aren't (a partly staged file is in both). */
export function splitChanges(files: GitFileRow[]): { staged: GitFileRow[]; changes: GitFileRow[] } {
  return { staged: files.filter((f) => f.staged), changes: files.filter((f) => f.unstaged) };
}

/** What committing does now: what is staged, or, with nothing staged, every change. */
export function commitPlan(branch: string | null, staged: number, changed: number): { label: string; all: boolean; ready: boolean } {
  const onto = branch ? ` to ${branch}` : "";
  if (staged > 0) return { label: `Commit${onto}`, all: false, ready: true };
  return { label: changed > 0 ? `Commit all${onto}` : `Commit${onto}`, all: true, ready: changed > 0 };
}

/** The branch picker's value for a new branch (never a branch name: those can't start with "+"). */
export const NEW_BRANCH = "+new";

/** The branch picker's choices: the local branches, then origin's branches not checked out yet. */
export function branchChoices(list: BranchList): { value: string; label: string; group: "Local" | "On origin" }[] {
  return [
    ...list.local.map((b) => ({ value: b, label: b, group: "Local" as const })),
    ...list.remote.map((b) => ({ value: b, label: `origin/${b}`, group: "On origin" as const })),
  ];
}

/** A pull request's first title, from its branch: "feature/add-login" -> "Add login". */
export function titleFromBranch(branch: string): string {
  const last = branch.split("/").pop() ?? branch;
  const words = last.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

/** The sync buttons: what each says, with the commits waiting to come down or go up. */
export function syncLabels(repo: Pick<GitRepoRow, "ahead" | "behind" | "upstream" | "branch" | "origin">):
  { pull: string; push: string; canPull: boolean; canPush: boolean } {
  return {
    pull: repo.behind ? `Pull ${repo.behind}` : "Pull",
    push: repo.upstream ? (repo.ahead ? `Push ${repo.ahead}` : "Push") : "Publish branch",
    canPull: repo.origin && Boolean(repo.upstream),
    canPush: repo.origin && Boolean(repo.branch),
  };
}
