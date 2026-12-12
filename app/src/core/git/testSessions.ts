// Synthetic sessions for the git tests: only the folders they touched and the files they edited.
import { Session } from "../claude/session";
import { Transcript } from "../claude/transcript";
import { DEFAULT_SETTINGS } from "../settings";
import { HOME } from "../testing/fixtures";

export interface FakeSession {
  sid: string;
  name?: string;
  cwd?: string;
  live?: boolean;
  dirs?: [string, number][];                    // folder -> when a tool touched it
  edits?: [number, string, string?][];          // when, which file, which tool (Edit)
}

/** A session whose one transcript touched `dirs` and edited `edits`. */
export function fakeSession(f: FakeSession): Session {
  const main = new Transcript(`/nowhere/${f.sid}.jsonl`, { home: HOME });
  for (const [dir, ts] of f.dirs ?? []) main.dirs.set(dir, ts);
  for (const [ts, path, tool = "Edit"] of f.edits ?? []) main.edits.push({ ts, path, tool });
  return new Session({ sid: f.sid, name: f.name ?? f.sid, cwd: f.cwd ?? "", live: f.live ?? true, status: "idle", pid: 1,
    tty: "ttys001", started: 0, statusSince: 0, main, agents: [] }, DEFAULT_SETTINGS);
}
