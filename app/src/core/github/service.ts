// What source control asks of GitHub, by a repository's id in the Git panel: its pull requests, one pull request and
// its diff, and opening and merging one. Answers are kept a little while, so opening and closing the panel doesn't
// ask again each time.
import type { GitHubStatus, MergeMethod, NewPull, PullDetail, PullDiff, PullsView } from "@shared/github";
import { diffLines } from "../git/diffLines";
import type { GitHubClient } from "./gh";

/** Where a repository listed in the Git panel is, and its name on GitHub. */
export type RepoLookup = (id: string) => { root: string; github: string | null } | null;

const STATUS_SECONDS = 60;
const PULLS_SECONDS = 30;
const DIFF_LINES = 8000;

export class GitHubService {
  private statusKept: { at: number; value: GitHubStatus } | null = null;
  private readonly pullsKept = new Map<string, { at: number; value: PullsView }>();

  constructor(private readonly repos: RepoLookup, private readonly client: GitHubClient,
    private readonly clock: () => number = () => Date.now() / 1000) {}

  /** gh's sign-in, asked again after a minute or when `fresh`. */
  async status(fresh = false): Promise<GitHubStatus> {
    const now = this.clock();
    if (!fresh && this.statusKept && now - this.statusKept.at < STATUS_SECONDS) return this.statusKept.value;
    const value = await this.client.status();
    this.statusKept = { at: now, value };
    return value;
  }

  /** A repository's open and recently merged pull requests (none when it isn't on GitHub). */
  async pulls(id: string, fresh = false): Promise<PullsView> {
    const { github } = this.lookup(id);
    if (!github) return { slug: github, open: [], merged: [] };
    const now = this.clock();
    const kept = this.pullsKept.get(id);
    if (!fresh && kept && now - kept.at < PULLS_SECONDS) return kept.value;
    const [open, merged] = await Promise.all([this.client.pulls(github, "open"), this.client.pulls(github, "merged")]);
    const value: PullsView = { slug: github, open, merged };
    this.pullsKept.set(id, { at: now, value });
    return value;
  }

  async pull(id: string, number: number): Promise<PullDetail> {
    return this.client.pull(this.slugOf(id), number);
  }

  async diff(id: string, number: number): Promise<PullDiff> {
    return diffLines(await this.client.diff(this.slugOf(id), number), DIFF_LINES);
  }

  /** Merges an open pull request; the repository's lists are read again afterwards. */
  async merge(id: string, number: number, method: MergeMethod): Promise<{ merged: boolean }> {
    const slug = this.slugOf(id);
    try {
      await this.client.merge(slug, number, method);
    } finally {
      this.forget(id);
    }
    return { merged: true };
  }

  /** Opens a pull request for a pushed branch; its number. */
  async create(id: string, pull: NewPull): Promise<{ number: number }> {
    const slug = this.slugOf(id);
    const title = pull.title.trim();
    if (!title) throw new Error("Give the pull request a title.");
    if (pull.head === pull.base) throw new Error("Choose a base branch other than the branch itself.");
    try {
      return { number: await this.client.create(slug, { ...pull, title, body: pull.body.trim() }) };
    } finally {
      this.forget(id);
    }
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

  /** The repository's name on GitHub. */
  slugOf(id: string): string {
    const { github } = this.lookup(id);
    if (!github) throw new Error("This repository isn't on GitHub.");
    return github;
  }
}
