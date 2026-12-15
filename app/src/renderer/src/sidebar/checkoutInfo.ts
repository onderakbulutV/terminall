import type { GitRepoRow } from "@shared/git";
import { isInside } from "@shared/workspaces";

// git reports macOS's temp folders under /private, where the workspace may name them without it.
const plain = (path: string): string => path.replace(/^\/private(?=\/(var|tmp)\/)/, "");

export function repoAt(path: string, repos: GitRepoRow[]): GitRepoRow | null {
  let best: GitRepoRow | null = null;
  for (const r of repos) if (isInside(plain(path), plain(r.root)) && r.root.length > (best?.root.length ?? -1)) best = r;
  return best;
}

export function changeCount(repo: GitRepoRow | null): { adds: number; dels: number } | null {
  if (!repo?.files.length) return null;
  const count = (v: string | null) => (v && v !== "-" ? Number(v) || 0 : 0);
  return { adds: repo.files.reduce((n, f) => n + count(f.adds), 0), dels: repo.files.reduce((n, f) => n + count(f.dels), 0) };
}
