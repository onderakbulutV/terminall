// What a background run changed in its worktree, between the snapshot taken before it started and now (its end),
// and why that may include more than the run's own work.
import type { Json } from "../json";
import type { Snapshot } from "../git/snapshot";
import { folderKey, type ChatWorld, type RunGit } from "./chatWorld";
import type { Card } from "./drafts";

const OTHERS = 5;      // other sessions named at most

const unavailable = (reason: string): Json => ({ state: "unavailable", reason });
const errorName = (e: unknown): string => (e instanceof Error ? e.name : typeof e);

/** The summary for the card's run, or null when no start was recorded. Never throws. */
export async function runChangesOf(card: Card, git: RunGit, world: ChatWorld): Promise<Json | null> {
  if (!Object.keys(card.runStart).length) return null;
  const start = card.runStart.git as Snapshot | null | undefined;
  if (!start) {
    return unavailable("The project folder isn't a git worktree (or git couldn't read it when the run started), so "
      + "its changes can't be shown.");
  }
  let out: Json;
  try {
    const end = await git.snapshot(start.top);
    if (!end) return unavailable("git couldn't read the worktree when the run ended.");
    out = { ...git.compare(start, end) };
  } catch (e) {
    return unavailable(`git couldn't compare the worktree (${errorName(e)}).`);
  }
  const mixed: string[] = [];
  if (Object.keys(start.dirty ?? {}).length) {
    mixed.push("The worktree already had uncommitted changes when the run started; a file changed again may hold "
      + "edits of both.");
  }
  const since = typeof card.runStart.at === "number" ? card.runStart.at : card.sentAt;
  const others = othersIn(world, start.top, since, card.runSession);
  if (others.length) mixed.push(`Other sessions worked in this repository during the run: ${others.join(", ")}.`);
  return { ...out, state: "complete", mixed };
}

/** The sessions (other than the run's own) active in this repository since the run started. */
function othersIn(world: ChatWorld, top: string, since: number, own: string): string[] {
  try {
    const key = folderKey(top);
    const found = world.sessions.filter((s) => s.sid !== own && s.cwd && s.lastTs >= since
      && folderKey(world.gitRoot(s.cwd) || s.cwd) === key).map((s) => s.name);
    return [...new Set(found)].sort().slice(0, OTHERS);
  } catch {
    return [];
  }
}
