// What General Agent Chat reads of the sessions, and the git it reads for a background run's summary. The worker
// gives it the dashboard's sessions; tests give it a FakeWorld. Nothing here types into a terminal.
import type { Turn } from "../claude/transcript";
import { runChanges, type RunChanges } from "../git/runChanges";
import { snapshot, type Snapshot } from "../git/snapshot";
import type { DispatchStore } from "./dispatch";
import type { ProjectSource, SessionLike } from "./routing";
import { realpath } from "./safetyPaths";

/** A session as the chat reads it: what routing and sending read, plus its raw status (idle, busy, shell…), when
 *  its record last changed, and when a turn was last interrupted. */
export interface ChatSession extends SessionLike {
  status: string;
  lastTs: number;
  main: { turns: readonly Turn[]; lastInterrupt: number } | null;
}

/** The sessions and folders the chat routes to, sends to and reads answers from. */
export interface ChatWorld extends DispatchStore, ProjectSource {
  readonly sessions: readonly ChatSession[];
  find(sid: string): ChatSession | undefined;
}

/** The git a background run's summary reads: how the worktree stands before and after it. */
export interface RunGit {
  snapshot(root: string): Promise<Snapshot | null>;
  compare(start: Snapshot, end: Snapshot): RunChanges;
}

export const realGit: RunGit = {
  snapshot: async (root) => snapshot(root),
  compare: (start, end) => runChanges(start, end),
};

/** One name per folder, however it was reached (a link, a trailing slash). */
export const folderKey = (root: string): string => realpath(root.replace(/\/+$/, "") || "/");
