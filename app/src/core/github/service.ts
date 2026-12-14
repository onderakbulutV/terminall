// What the Git panel asks about GitHub, by a repository's id in the panel: whether you let it use GitHub, its pull
// requests, one pull request and its diff. A repository you haven't let use GitHub asks GitHub nothing. Answers are
// kept a little while, so opening and closing the panel doesn't ask again each time.
import type { GitHubStatus, MergeMethod, NewPull, PullDetail, PullDiff, PullsView } from "@shared/github";
import { diffLines } from "../git/diffLines";
import type { GitHubAccess } from "./access";
import type { GitHubClient } from "./gh";

/** Where a repository listed in the Git panel is, and its name on GitHub. */
export type RepoLookup = (id: string) => { root: string; github: string | null } | null;

const STATUS_SECONDS = 60;
const PULLS_SECONDS = 30;
const DIFF_LINES = 8000;

export class GitHubService {
  private statusKept: { at: number; value: GitHubStatus } | null = null;
  private readonly pullsKept = new Map<string, { at: number; value: PullsView }>();

  constructor(private readonly repos: RepoLookup, private readonly access: GitHubAccess, private readonly client: GitHubClient,
    private readonly clock: () => number = () => Date.now() / 1000) {}

  /** gh's sign-in, asked again after a minute or when `fresh`. */
  async status(fresh = false): Promise<GitHubStatus> {
    const now = this.clock();
    if (!fresh && this.statusKept && now - this.statusKept.at < STATUS_SECONDS) return this.statusKept.value;
    const value = await this.client.status();
    this.statusKept = { at: now, value };
    return value;
  }

  /** A repository's open and recently merged pull requests (none until you let it use GitHub). */
  async pulls(id: string, fresh = false): Promise<PullsView> {
    const { root, github } = this.lookup(id);
    const allowed = this.access.allowed(root);
    if (!allowed || !github) return { allowed, slug: github, open: [], merged: [] };
    const now = this.clock();
    const kept = this.pullsKept.get(id);
    if (!fresh && kept && now - kept.at < PULLS_SECONDS) return kept.value;
    const [open, merged] = await Promise.all([this.client.pulls(github, "open"), this.client.pulls(github, "merged")]);
    const value: PullsView = { allowed, slug: github, open, merged };
    this.pullsKept.set(id, { at: now, value });
    return value;
  }

  async pull(id: string, number: number): Promise<PullDetail> {
    return this.client.pull(this.slugAllowed(id), number);
  }

  async diff(id: string, number: number): Promise<PullDiff> {
    return diffLines(await this.client.diff(this.slugAllowed(id), number), DIFF_LINES);
  }

  /** Merges an open pull request; the repository's lists are read again afterwards. */
  async merge(id: string, number: number, method: MergeMethod): Promise<{ merged: boolean }> {
    const slug = this.slugAllowed(id);
    try {
      await this.client.merge(slug, number, method);
    } finally {
      this.forget(id);
    }
    return { merged: true };
  }

  /** Opens a pull request for a pushed branch; its number. */
  async create(id: string, pull: NewPull): Promise<{ number: number }> {
    const slug = this.slugAllowed(id);
    const title = pull.title.trim();
    if (!title) throw new Error("Give the pull request a title.");
    if (pull.head === pull.base) throw new Error("Choose a base branch other than the branch itself.");
    try {
      return { number: await this.client.create(slug, { ...pull, title, body: pull.body.trim() }) };
    } finally {
      this.forget(id);
    }
  }

  /** Lets the repository use GitHub, or stops it. */
  allow(id: string, allowed: boolean): { allowed: boolean } {
    this.access.set(this.lookup(id).root, allowed);
    this.pullsKept.delete(id);
    return { allowed };
  }

  /** Forgets what was kept for a repository (after a change made through GitHub). */
  forget(id: string): void {
    this.pullsKept.delete(id);
  }

  private lookup(id: string): { root: string; github: string | null } {
    const repo = this.repos(String(id));
    if (!repo) throw new Error("That repository isn't in the Git panel any more.");
    return repo;
  }

  /** The repository's name on GitHub, when you let it use GitHub. */
  slugAllowed(id: string): string {
    const { root, github } = this.lookup(id);
    if (!github) throw new Error("This repository isn't on GitHub.");
    if (!this.access.allowed(root)) throw new Error("terminALL may not use GitHub for this repository. Allow it in the Git panel first.");
    return github;
  }
}
