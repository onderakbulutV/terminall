// The repositories you let terminALL use your GitHub sign-in for (github-access.json next to the window's settings),
// by their folders. Nothing else is asked of GitHub. Without a path (tests) it is kept in memory only.
import { isObject } from "../json";
import { errorReason, readText, toJsonText, writeFileAtomic } from "../config/files";

export const ACCESS_FILE_NAME = "github-access.json";
const VERSION = 1;

export class GitHubAccess {
  private roots = new Set<string>();
  /** Why the file couldn't be read ("" when it could); it is never written over then. */
  readonly problem: string = "";

  constructor(private readonly path: string | null, private readonly write = writeFileAtomic) {
    if (!path) return;
    const text = readText(path);
    if (text instanceof Error) {
      this.problem = `Couldn't read which repositories may use GitHub (${errorReason(text)}).`;
      return;
    }
    if (text === null) return;
    try {
      const data: unknown = JSON.parse(text);
      if (isObject(data) && Array.isArray(data.repositories)) {
        for (const root of data.repositories) if (typeof root === "string" && root.startsWith("/")) this.roots.add(root);
      }
    } catch {
      this.problem = "The list of repositories that may use GitHub isn't valid JSON.";
    }
  }

  allowed(root: string): boolean {
    return this.roots.has(root);
  }

  /** Lets the repository at `root` use GitHub, or stops it; written to the file before it applies. */
  set(root: string, allowed: boolean): void {
    if (this.problem) throw new Error(this.problem);
    const next = new Set(this.roots);
    if (allowed) next.add(root);
    else next.delete(root);
    if (this.path) this.write(this.path, toJsonText({ version: VERSION, repositories: [...next].sort() }));
    this.roots = next;
  }
}
