// The source control view's decisions, without DOM: which repository it shows, how its changes split into staged and
// not, what the commit button says and does, the branch picker's choices, and a new pull request's first title.
import type { BranchList, GitFileRow, GitRepoRow } from "@shared/git";
import { ago } from "./pulls";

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

/** What talking to the remote does next. */
export type SyncKind = "publish" | "pull" | "push" | "fetch";

export interface SyncAction {
  /** The one action the main button does now; null when there is none (no remote, or no branch). */
  kind: SyncKind | null;
  label: string;
  /** The line under it: when it last fetched, or why there is nothing to do. */
  note: string;
}

/** "Fetched 5m ago" from when the repository last fetched. */
export function fetchedText(fetched: number | null, now: number): string {
  if (fetched === null) return "Never fetched";
  const when = ago(new Date(fetched).toISOString(), now);
  return when === "now" ? "Fetched just now" : `Fetched ${when} ago`;
}

/** The main sync button, chosen by where the branch stands: publish a branch origin doesn't have, pull what is
 *  waiting (first, when both sides moved on: a push would be refused), push what isn't on origin, else fetch. */
export function syncAction(repo: Pick<GitRepoRow, "ahead" | "behind" | "upstream" | "branch" | "origin" | "fetched">, now: number): SyncAction {
  if (!repo.origin) return { kind: null, label: "", note: "No remote: this repository isn't on a server." };
  if (!repo.branch) return { kind: null, label: "", note: "HEAD is detached: switch to a branch to pull or push." };
  if (!repo.upstream) return { kind: "publish", label: "Publish branch", note: `${repo.branch} isn't on origin yet` };
  const fetched = fetchedText(repo.fetched, now);
  if (repo.behind) {
    return { kind: "pull", label: `Pull ↓${repo.behind}`, note: repo.ahead ? `Then push ↑${repo.ahead} · ${fetched}` : fetched };
  }
  if (repo.ahead) return { kind: "push", label: `Push ↑${repo.ahead}`, note: fetched };
  return { kind: "fetch", label: "Fetch", note: fetched };
}
