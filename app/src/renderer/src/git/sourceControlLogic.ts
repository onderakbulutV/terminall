// The source control view's decisions, without DOM: which repository it shows, how its changes split into staged and
// not, what the commit button says and does, the branch picker's choices, and a new pull request's first title.
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { ago } from "./pulls";

/** The repository shown: the one chosen before while it is listed, else the first with changes, else the first. */
export function pickRepo(repos: GitRepoRow[], chosen: string | null): GitRepoRow | null {
  return repos.find((r) => r.id === chosen) ?? repos.find((r) => r.files.length > 0) ?? repos[0] ?? null;
}

/** The changes staged for the next commit, and those that aren't (a partly staged file is in both). */
export function splitChanges(files: GitFileRow[]): { staged: GitFileRow[]; changes: GitFileRow[] } {
  return { staged: files.filter((f) => f.staged), changes: files.filter((f) => f.unstaged) };
}

/** The one action button under the message, as it is now: Commit while there are changes (what is staged, or every
 *  change when nothing is), else Sync Changes when origin and the branch differ, Publish Branch for a branch origin
 *  doesn't have, or Commit turned off when there is nothing to do. */
export type Primary =
  | { kind: "commit"; label: string; enabled: boolean; all: boolean; title: string }
  | { kind: "sync"; label: string; title: string }
  | { kind: "publish"; label: string; title: string };

export function primaryAction(repo: Pick<GitRepoRow, "branch" | "upstream" | "origin" | "ahead" | "behind">,
  staged: number, changed: number, message: string): Primary {
  const onto = repo.branch ? ` on ${repo.branch}` : "";
  if (changed > 0) {
    const all = staged === 0;
    return { kind: "commit", label: "Commit", enabled: message.trim() !== "", all,
      title: message.trim() ? (all ? `Nothing is staged: commits every change${onto}` : `Commits the staged changes${onto}`) : "Write a commit message first" };
  }
  if (repo.origin && repo.branch && !repo.upstream) return { kind: "publish", label: "Publish Branch", title: `Pushes ${repo.branch} to origin and tracks it` };
  if (repo.origin && repo.branch && (repo.ahead || repo.behind)) {
    const counts = [repo.behind ? `${repo.behind}↓` : "", repo.ahead ? `${repo.ahead}↑` : ""].filter(Boolean).join(" ");
    return { kind: "sync", label: `Sync Changes ${counts}`, title: "Pulls what origin has, then pushes what it doesn't" };
  }
  return { kind: "commit", label: "Commit", enabled: false, all: false, title: "There are no changes to commit" };
}

/** The message field's placeholder: what ⌘Enter does, and on which branch. */
export const messagePlaceholder = (branch: string | null): string =>
  branch ? `Message (⌘Enter to commit on “${branch}”)` : "Message (⌘Enter to commit)";

/** A pull request's first title, from its branch: "feature/add-login" -> "Add login". */
export function titleFromBranch(branch: string): string {
  const last = branch.split("/").pop() ?? branch;
  const words = last.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

/** "Fetched 5m ago" from when the repository last fetched. */
export function fetchedText(fetched: number | null, now: number): string {
  if (fetched === null) return "Never fetched";
  const when = ago(new Date(fetched).toISOString(), now);
  return when === "now" ? "Fetched just now" : `Fetched ${when} ago`;
}
