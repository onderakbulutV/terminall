// What the sessions did besides their transcripts, found on a slower rescan than the sessions' (git and the disk
// are slow): files changed on disk in the live sessions' folders, and recent commits in their repositories.
import type { Session } from "../claude/session";
import { CommitCache, recentCommits, type RepoCommit } from "../git/commits";
import type { GitRoots } from "../git/root";
import { scanMtimes } from "../git/scanMtimes";
import { recentEdits, repoCandidates, type RecentEdit } from "../git/sessionRepos";

/** Seconds between disk scans, and between reads of the recent commits (the Python app's DISK_RESCAN, GIT_RESCAN). */
export const DISK_RESCAN = 8;
export const GIT_RESCAN = 10;
const HOUR = 3600;

/** The slow reads, replaceable in tests. */
export interface RecentWorkReads {
  scan(root: string, since: number, home: string): Map<string, number>;
  commits(repos: Map<string, string>): RepoCommit[];
}

/** This Mac's disk and git; each repository's commits are read again only when its refs moved. */
function realReads(): RecentWorkReads {
  const cache = new CommitCache();
  return { scan: scanMtimes, commits: (repos) => recentCommits(repos, {}, cache) };
}

export class RecentWork {
  /** Files changed on disk: path -> modification time. */
  disk = new Map<string, number>();
  commits: RepoCommit[] = [];
  private lastDisk = -Infinity;
  private lastGit = -Infinity;

  /** `historyHours`: how far back the disk scan looks (read at each scan, so a settings change applies). */
  constructor(private readonly git: GitRoots, private readonly historyHours: () => number,
    private readonly reads: RecentWorkReads = realReads()) {}

  /** Rescans what is due: the disk every DISK_RESCAN seconds, the commits every GIT_RESCAN. */
  refresh(sessions: Session[], now: number): void {
    if (now - this.lastDisk > DISK_RESCAN) {
      this.disk = this.scanDisk(sessions, now - this.historyHours() * HOUR);
      this.lastDisk = now;
    }
    if (now - this.lastGit > GIT_RESCAN) {
      this.commits = this.reads.commits(repoCandidates(sessions, this.git, now));
      this.lastGit = now;
    }
  }

  /** Files edited recently, newest first: by the sessions' tools, and on disk in their folders. */
  edits(sessions: Session[], limit: number): RecentEdit[] {
    return recentEdits(sessions, { disk: this.disk, limit });
  }

  private scanDisk(sessions: Session[], since: number): Map<string, number> {
    const disk = new Map<string, number>();
    const roots = new Set(sessions.filter((s) => s.live && s.cwd).map((s) => s.cwd));
    for (const root of roots) for (const [path, mtime] of this.reads.scan(root, since, this.git.home)) disk.set(path, mtime);
    return disk;
  }
}
