// Session tags as the window sees them: the tags, which sessions have which, and the replies to a change.

import type { AgentId } from "./agents";

/** A tag on a session: its id, name and colour (tone 0 to 7, from its id, so a rename keeps the colour). */
export interface TagChip {
  id: string;
  name: string;
  tone: number;
}

/** A tag in Settings › Tags, with how many sessions it is on. */
export interface TagInfo extends TagChip {
  count: number;
}

/** A session that can have tags. `owner` is who its tags belong to; it goes back with a change. */
export interface TagRosterRow {
  sid: string;
  owner: string;
  /** False: its tags last until terminALL closes (it can't be recognised after a restart). */
  durable: boolean;
  name: string;
  agent: AgentId;
  project: string;
  /** Its terminal (tty), while it is open. */
  where: string;
  live: boolean;
  /** The ids of its tags. */
  on: string[];
}

export interface TagRoster {
  tags: TagInfo[];
  rows: TagRosterRow[];
  /** What went wrong reading the tags file, for the user. */
  problems: string[];
}

/** After creating, renaming or deleting a tag: every tag as it is now, and why the change failed ("" when it
 *  didn't). `removed`: how many sessions a deleted tag was taken off. */
export interface TagChange {
  tags: TagInfo[];
  error: string;
  removed: number;
}

/** After setting a session's tags: its tags as saved, or why nothing was saved. */
export interface TagAssignment {
  on: string[];
  error: string;
}

/** "on 2 sessions", "not on any session". */
export const tagUses = (count: number): string =>
  count > 0 ? `on ${count} session${count === 1 ? "" : "s"}` : "not on any session";
