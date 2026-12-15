// Claude Code's sessions on this Mac: the open ones (a record per process in ~/.claude/sessions) and the ones
// closed within the history window (their transcripts in ~/.claude/projects), each with its subagents.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { ReadTail } from "../files";
import { isObject, num, obj, parseLine, str, type Json } from "../json";
import type { CoreSettings } from "../settings";
import type { ProcessTable } from "../system/processes";
import type { PriceTable } from "./pricing";
import { Session } from "./session";
import { Transcript } from "./transcript";

const TRANSCRIPT_RESCAN = 10; // seconds between looks for new transcript files

export interface ClaudeFolders {
  sessions: string;   // ~/.claude/sessions
  projects: string;   // ~/.claude/projects
  settings: string;   // ~/.claude/settings.json
}

export interface ClaudeDeps {
  read: ReadTail;
  processes: ProcessTable;
  home: string;
  settings: CoreSettings;
  prices?: PriceTable;
  /** false: keep every event of the transcripts (a report counts the whole day); the dashboard keeps the recent ones. */
  trim?: boolean;
}

export interface ClaudeScan {
  sessions: Session[];
  /** The open sessions' records, as Claude Code wrote them (for the format check). */
  records: Json[];
  /** Session files without a session id or pid. */
  malformed: number;
}

export const claudeFolders = (claudeDir: string): ClaudeFolders => ({
  sessions: join(claudeDir, "sessions"),
  projects: join(claudeDir, "projects"),
  settings: join(claudeDir, "settings.json"),
});

export class ClaudeSessions {
  private readonly transcripts = new Map<string, Transcript>();
  private used = new Set<string>();             // the transcripts this scan read: the others are let go after it
  private recentPaths: string[] = [];
  private lastGlob = -Infinity;
  private largeContext = false;

  constructor(
    private readonly folders: ClaudeFolders,
    private readonly deps: ClaudeDeps,
  ) {}

  /** Looks for new transcripts on the next scan (a prompt just sent may have started one). */
  rescan(): void {
    this.lastGlob = -Infinity;
  }

  scan(now: number): ClaudeScan {
    this.used = new Set();
    const { live, malformed } = this.liveRecords();
    const info = this.deps.processes([...live.values()].map((r) => num(r.pid)));
    if (now - this.lastGlob > TRANSCRIPT_RESCAN) this.lookForTranscripts(now);

    const sessions: Session[] = [];
    const seen = new Set<string>();
    for (const [sid, record] of live) {
      const process = info.get(num(record.pid));
      const command = process?.command.toLowerCase() ?? "";
      const alive = Boolean(process) && (command.includes("claude") || command.includes("node"));
      // "??": no terminal (claude -p, a background run): shown like a closed tab, so nothing is typed into it
      const tty = process && process.tty !== "??" ? process.tty : "-";
      const session = this.build(sid, this.transcriptPath(sid), record, alive, tty);
      seen.add(sid);
      // Claude Code keeps a background process ready for its next background job: until one takes it, it has no
      // conversation and isn't a session to list
      if (session.background && !session.main?.records) continue;
      sessions.push(session);
    }
    for (const path of this.recentPaths) {
      const sid = basename(path, ".jsonl");
      if (seen.has(sid)) continue;
      seen.add(sid);
      const session = this.build(sid, path, null, false, "-");
      if (session.main?.msgs.size) sessions.push(session);
    }
    // a transcript no session shows any more (closed and past the history window) isn't kept in memory
    for (const path of [...this.transcripts.keys()]) if (!this.used.has(path)) this.transcripts.delete(path);
    return { sessions, records: [...live.values()], malformed };
  }

  /** The records of the sessions whose process says it is open, by session id. */
  private liveRecords(): { live: Map<string, Json>; malformed: number } {
    const live = new Map<string, Json>();
    let malformed = 0;
    for (const name of listDir(this.folders.sessions).filter((n) => n.endsWith(".json"))) {
      const record = readJson(join(this.folders.sessions, name));
      if (record === undefined) continue;              // usually caught mid-write: read again next time
      if (isObject(record) && str(record.sessionId) && num(record.pid)) live.set(str(record.sessionId), record);
      else malformed += 1;
    }
    return { live, malformed };
  }

  /** The transcripts written within the history window (closed sessions show from them). */
  private lookForTranscripts(now: number): void {
    const cut = now - this.deps.settings.historyHours * 3600;
    this.recentPaths = [];
    for (const project of listDir(this.folders.projects)) {
      const dir = join(this.folders.projects, project);
      for (const name of listDir(dir).filter((n) => n.endsWith(".jsonl"))) {
        const path = join(dir, name);
        if (modified(path) >= cut) this.recentPaths.push(path);
      }
    }
    this.lastGlob = now;
    this.largeContext = str(obj(readJson(this.folders.settings)).model).includes("[1m]");
  }

  /** The newest transcript of a session (it may have moved to another project folder). */
  private transcriptPath(sid: string): string | null {
    let best: string | null = null;
    let bestTime = -Infinity;
    for (const project of listDir(this.folders.projects)) {
      const path = join(this.folders.projects, project, `${sid}.jsonl`);
      const time = modified(path);
      if (time > bestTime) [best, bestTime] = [path, time];
    }
    return best;
  }

  private transcript(path: string, isAgent = false): Transcript {
    this.used.add(path);
    let t = this.transcripts.get(path);
    if (!t) {
      t = new Transcript(path, { home: this.deps.home, prices: this.deps.prices, trim: this.deps.trim });
      this.transcripts.set(path, t);
      if (isAgent) t.desc = str(obj(readJson(path.replace(/\.jsonl$/, ".meta.json"))).description).trim();
    }
    t.update(this.deps.read, isAgent);
    return t;
  }

  private build(sid: string, path: string | null, record: Json | null, alive: boolean, tty: string): Session {
    const main = path ? this.transcript(path) : null;
    const agentsDir = path ? join(path.replace(/\.jsonl$/, ""), "subagents") : "";
    const agents = agentsDir
      ? listDir(agentsDir).filter((n) => n.endsWith(".jsonl")).map((n) => this.transcript(join(agentsDir, n), true))
      : [];
    const r = record ?? {};
    const cwd = str(r.cwd) || main?.cwd || "";
    return new Session({
      sid,
      name: str(r.name) || basename(cwd) || sid.slice(0, 8),
      cwd,
      live: Boolean(record) && alive,
      status: alive ? str(r.status) : "",
      pid: num(r.pid) || null,
      tty: alive ? tty : "-",
      started: num(r.startedAt) / 1000,
      statusSince: alive ? num(r.statusUpdatedAt) / 1000 : 0,
      main,
      agents,
      largeContext: this.largeContext,
      background: str(r.kind) === "bg",
      jobId: str(r.jobId),
    }, this.deps.settings);
  }
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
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

/** A JSON file's content; undefined when it can't be read or parsed. */
function readJson(path: string): unknown {
  try {
    return parseLine(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}
