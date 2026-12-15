import type { GitRepoRow } from "@shared/git";
import { checkoutOf, placesOf, type Workspace } from "@shared/workspaces";

export interface Root {
  workspace: string;
  root: string;
}

export const rootsOf = (workspaces: Workspace[]): Root[] =>
  workspaces.flatMap((w) => placesOf(w).map((root) => ({ workspace: w.id, root })));

export function rootFor(cwd: string | undefined, workspaces: Workspace[]): Root | null {
  for (const w of workspaces) {
    const root = cwd ? checkoutOf(cwd, w) : null;
    if (root) return { workspace: w.id, root };
  }
  return rootsOf(workspaces)[0] ?? null;
}

export type ChangeTone = "changed" | "new" | null;

const plain = (path: string): string => path.replace(/^\/private(?=\/(var|tmp)\/)/, "");

export function changesUnder(root: string, repo: GitRepoRow | null): Map<string, ChangeTone> {
  const out = new Map<string, ChangeTone>();
  if (!repo) return out;
  const prefix = plain(root) === plain(repo.root) ? "" : plain(root).slice(plain(repo.root).length + 1) + "/";
  for (const f of repo.files) {
    if (prefix && !f.path.startsWith(prefix)) continue;
    const rel = f.path.slice(prefix.length);
    const tone: ChangeTone = f.badge === "??" || f.badge === "A" ? "new" : f.badge === "D" ? null : "changed";
    if (!tone) continue;
    out.set(rel, tone);
    for (let cut = rel.lastIndexOf("/"); cut > 0; cut = rel.lastIndexOf("/", cut - 1)) {
      const dir = rel.slice(0, cut);
      if (!out.has(dir)) out.set(dir, "changed");
    }
  }
  return out;
}
