// Reading `git status --porcelain=v1 -z`.

export interface PorcelainEntry {
  xy: string;            // the two status letters ("??" for untracked)
  path: string;          // relative to the repository root
  old: string | null;    // the old path of a rename or copy
}

/** Every entry of `git status --porcelain=v1 -z` output. */
export function parsePorcelain(out: string): PorcelainEntry[] {
  const parts = out.split("\0");
  const entries: PorcelainEntry[] = [];
  let i = 0;
  while (i < parts.length) {
    const e = parts[i];
    if (e.length < 4) {
      i += 1;
      continue;
    }
    const xy = e.slice(0, 2);
    let old: string | null = null;
    if ("RC".includes(xy[0]) && i + 1 < parts.length) {
      old = parts[i + 1];
      i += 2;
    } else {
      i += 1;
    }
    entries.push({ xy, path: e.slice(3), old });
  }
  return entries;
}
