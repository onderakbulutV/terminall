// How the Git panel lays out its repositories: under the workspace holding each one, in the workspaces' order, and
// the rest (repositories your sessions work in outside any workspace) under Other. No DOM.
import type { GitRepoRow } from "@shared/git";
import { workspaceOf, type Workspace } from "@shared/workspaces";

export interface GitGroup {
  /** The workspace's id; "" for Other. */
  key: string;
  name: string;
  repos: GitRepoRow[];
}

export function groupRepos(repos: GitRepoRow[], workspaces: Workspace[]): GitGroup[] {
  const groups = new Map<string, GitGroup>(workspaces.map((w) => [w.id, { key: w.id, name: w.name, repos: [] }]));
  const other: GitGroup = { key: "", name: "Other", repos: [] };
  for (const repo of repos) (groups.get(workspaceOf(repo.root, workspaces)?.id ?? "") ?? other).repos.push(repo);
  return [...groups.values(), other].filter((g) => g.repos.length > 0);
}

/** How far the branch is from its upstream ("1↓ 2↑": behind, then ahead), or "" when level or not tracking one. */
export function aheadBehind(repo: Pick<GitRepoRow, "ahead" | "behind">): string {
  return [repo.behind ? `${repo.behind}↓` : "", repo.ahead ? `${repo.ahead}↑` : ""].filter(Boolean).join(" ");
}

/** A changed file's name and the folder it is in ("src/app.ts" -> ["app.ts", "src"]). */
export function splitPath(path: string): [name: string, folder: string] {
  const at = path.lastIndexOf("/");
  return at < 0 ? [path, ""] : [path.slice(at + 1), path.slice(0, at)];
}
