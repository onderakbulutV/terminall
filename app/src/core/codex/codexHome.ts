// What Codex keeps in its folder (~/.codex): rollouts, thread titles, and when a codex process opened a thread.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isObject, parseLine, str } from "../json";
import { THREAD_ID } from "./threads";

const WHOLE_THREAD_ID = new RegExp(`^${THREAD_ID.source}$`);

/** Codex's folder: $CODEX_HOME, else ~/.codex. */
export function codexHome(env: Record<string, string | undefined>, userHome: string): string {
  return env.CODEX_HOME || join(userHome, ".codex");
}

/** The rollouts (sessions/YYYY/MM/DD/rollout-*.jsonl) written since `since`. */
export function rolloutPaths(home: string, since: number): string[] {
  const paths: string[] = [];
  const sessions = join(home, "sessions");
  for (const year of listDir(sessions)) {
    for (const month of listDir(join(sessions, year))) {
      for (const day of listDir(join(sessions, year, month))) {
        const dir = join(sessions, year, month, day);
        for (const name of listDir(dir)) {
          if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
          const path = join(dir, name);
          if (modified(path) >= since) paths.push(path);
        }
      }
    }
  }
  return paths;
}

/** thread id -> the title Codex gave it (session_index.jsonl; the last line for an id wins). */
export function threadNames(home: string): Map<string, string> {
  const names = new Map<string, string>();
  let text: string;
  try {
    text = readFileSync(join(home, "session_index.jsonl"), "utf8");
  } catch {
    return names;
  }
  for (const line of text.split("\n")) {
    const record = parseLine(line);
    if (!isObject(record)) continue;
    const id = str(record.id);
    const name = record.thread_name;
    if (id && name) names.set(id, String(name));
  }
  return names;
}

/** thread id -> when a codex process opened it (tui-thread-reference-capabilities/<id>). */
export function attachTimes(home: string): Map<string, number> {
  const times = new Map<string, number>();
  const dir = join(home, "tui-thread-reference-capabilities");
  for (const name of listDir(dir)) {
    if (!WHOLE_THREAD_ID.test(name)) continue;
    const time = modified(join(dir, name));
    if (time > -Infinity) times.set(name, time);
  }
  return times;
}

/** A folder's entries, without hidden ones (as a glob's *); empty when it can't be read. */
function listDir(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => !name.startsWith("."));
  } catch {
    return [];
  }
}

/** A file's modification time in seconds; -Infinity when it isn't there. */
function modified(path: string): number {
  try {
    return statSync(path).mtimeMs / 1000;
  } catch {
    return -Infinity;
  }
}
