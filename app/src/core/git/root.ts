import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Finds git repositories by folder, remembering every folder it walked. */
export class GitRoots {
  private readonly cache = new Map<string, string | null>();

  constructor(private readonly home: string) {}

  /** The nearest folder at or above `dir` with a .git, looked for only inside the home folder. */
  rootOf(dir: string): string | null {
    const chain: string[] = [];
    let root: string | null = null;
    for (let d = dir; d && d.startsWith(this.home + "/"); d = dirname(d)) {
      const known = this.cache.get(d);
      if (known !== undefined) {
        root = known;
        break;
      }
      chain.push(d);
      if (existsSync(join(d, ".git"))) {
        root = d;
        break;
      }
    }
    for (const d of chain) this.cache.set(d, root);
    return root;
  }

  /** The project a folder belongs to: its repository's name, else its own name ("" when unknown). */
  projectOf(dir: string): string {
    if (!dir) return "";
    return basename(this.rootOf(dir) ?? dir.replace(/\/+$/, "")) || dir;
  }
}
