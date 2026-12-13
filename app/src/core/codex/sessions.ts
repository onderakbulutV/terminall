// Codex's sessions on this Mac: a row per codex process in a terminal, plus the recent threads no process has
// open (closed). Each row's status comes from its rollout (a turn is running) and its screen (a prompt).
import { basename } from "node:path";
import type { ReadTail } from "../files";
import type { CoreSettings } from "../settings";
import type { TtyProcessTable, WorkingDirs } from "../system/processes";
import { RAW_BUSY, RAW_IDLE, RAW_WAITING, Session } from "../claude/session";
import { attachTimes, rolloutPaths, threadNames } from "./codexHome";
import { newestLimits, type CodexLimits } from "./limits";
import { CodexOwners, type Owner } from "./owners";
import type { Question } from "../questions/question";
import { parseCodexQuestion, type ReadQuestion } from "./questions";
import { CodexTranscript } from "./rollout";
import { codexProcesses, footerTitle, match, threadId, type CodexProcess, type Thread } from "./threads";

const TRANSCRIPT_RESCAN = 10;  // seconds between looks for new rollout files
const PROCESS_RESCAN = 2.5;    // seconds between looks for codex processes

export interface CodexDeps {
  read: ReadTail;
  processes: TtyProcessTable;
  workingDirs: WorkingDirs;
  /** The text a terminal shows now; undefined when it can't be read (the last prompt seen on it is kept). */
  screen: (tty: string) => string | undefined;
  /** The user's home folder. */
  home: string;
  settings: CoreSettings;
  /** pid -> when it started ("YYYYmmddHHMMSS"), so a window's tags outlive a restart; none keeps them in memory. */
  processStarts?: (pids: number[]) => Map<number, string>;
  /** false: keep every event of the rollouts (a report counts the whole day). */
  trim?: boolean;
  /** Reads a menu Codex's own parser doesn't know (Claude Code's parser), so it still shows as a prompt. */
  readOtherPrompt?: ReadQuestion;
}

export interface CodexScan {
  sessions: Session[];
  /** The newest usage limits any rollout reported. */
  limits: CodexLimits | null;
  /** sid -> the prompt on its screen. */
  questions: Map<string, Question>;
  /** sid -> who its tags belong to. */
  owners: Map<string, Owner>;
  /** A window's own owner -> the thread's owner, for windows whose thread is known for sure. */
  adoptions: Map<string, string>;
}

export class CodexSessions {
  private readonly transcripts = new Map<string, CodexTranscript>();
  private readonly owners = new CodexOwners();
  private readonly questions = new Map<string, Question>();
  private procs: CodexProcess[] = [];
  private cwds = new Map<number, string>();
  private starts = new Map<number, string>();
  private paths: string[] = [];
  private names = new Map<string, string>();
  private attached = new Map<string, number>();
  private lastGlob = -Infinity;
  private lastProcessScan = -Infinity;

  /** codexHome: Codex's folder (~/.codex). */
  constructor(
    private readonly codexHome: string,
    private readonly deps: CodexDeps,
  ) {}

  /** Looks for new rollouts and codex processes on the next scan (a prompt just sent may have started one). */
  rescan(): void {
    this.lastGlob = -Infinity;
    this.lastProcessScan = -Infinity;
  }

  scan(now: number): CodexScan {
    if (now - this.lastProcessScan > PROCESS_RESCAN) this.lookForProcesses(now);
    if (now - this.lastGlob > TRANSCRIPT_RESCAN) this.lookForRollouts(now);
    const { transcripts, threads } = this.readRollouts();
    const screens = new Map(this.procs.map((p) => [p.tty, this.deps.screen(p.tty)]));
    const footers = new Map(this.procs.map((p) => [p.tty, footerTitle(screens.get(p.tty) ?? "", p.cwd, this.deps.home)]));
    const matches = match(this.procs, threads, footers);

    const sessions: Session[] = [];
    const owners = new Map<string, Owner>();
    const adoptions = new Map<string, string>();
    for (const p of this.procs) {
      const tid = matches.threads.get(p.pid) ?? "";
      const sid = `codex:${p.pid}`;
      owners.set(sid, this.owners.owner(p.pid, this.starts.get(p.pid) ?? "", tid, matches.how.get(p.pid), adoptions));
      const asking = this.readPrompt(sid, screens.get(p.tty)) !== null;
      sessions.push(this.liveSession(p, tid, transcripts.get(tid) ?? null, asking));
    }
    const open = new Set(matches.threads.values());
    for (const [tid, tr] of transcripts) {
      if (open.has(tid) || !tr.msgs.size) continue;
      const sid = `codex:${tid}`;
      sessions.push(this.closedSession(sid, tr));
      owners.set(sid, { owner: sid, durable: true });
    }
    this.forgetPrompts(this.procs.map((p) => `codex:${p.pid}`));
    return {
      sessions,
      limits: newestLimits([...transcripts.values()].map((t) => t.limits)),
      questions: new Map(this.questions),
      owners,
      adoptions,
    };
  }

  /** The codex processes in terminals, with their folders and start times. */
  private lookForProcesses(now: number): void {
    const procs = codexProcesses(this.deps.processes(), now);
    const fresh = procs.map((p) => p.pid).filter((pid) => !this.cwds.has(pid));
    if (fresh.length) for (const [pid, dir] of this.deps.workingDirs(fresh)) this.cwds.set(pid, dir);
    for (const p of procs) p.cwd = this.cwds.get(p.pid) ?? "";
    this.cwds = new Map(procs.filter((p) => p.cwd).map((p) => [p.pid, p.cwd]));
    // a ps that failed this time keeps the start already known for a pid still listed
    const pids = procs.map((p) => p.pid);
    const starts = this.deps.processStarts?.(pids) ?? new Map<number, string>();
    this.starts = new Map(pids.flatMap((pid) => {
      const start = starts.get(pid) || this.starts.get(pid);
      return start ? [[pid, start] as const] : [];
    }));
    this.procs = procs;
    this.lastProcessScan = now;
  }

  /** The rollouts written within the history window, the threads' titles, and when each was opened. */
  private lookForRollouts(now: number): void {
    this.paths = rolloutPaths(this.codexHome, now - this.deps.settings.historyHours * 3600);
    this.names = threadNames(this.codexHome);
    this.attached = attachTimes(this.codexHome);
    this.lastGlob = now;
    const kept = new Set(this.paths);
    for (const path of this.transcripts.keys()) if (!kept.has(path)) this.transcripts.delete(path);
  }

  /** Reads what each rollout appended: thread id -> its transcript, and the threads to match. */
  private readRollouts(): { transcripts: Map<string, CodexTranscript>; threads: Thread[] } {
    const transcripts = new Map<string, CodexTranscript>();
    const threads: Thread[] = [];
    for (const path of this.paths) {
      const tid = threadId(path);
      if (!tid) continue;
      let tr = this.transcripts.get(path);
      if (!tr) {
        tr = new CodexTranscript(path, { home: this.deps.home, trim: this.deps.trim });
        this.transcripts.set(path, tr);
      }
      tr.update(this.deps.read);
      tr.title = this.names.get(tid) ?? tr.title;
      transcripts.set(tid, tr);
      threads.push({ id: tid, path, cwd: tr.cwd, attached: this.attached.get(tid) ?? tr.lastTs, name: tr.title });
    }
    return { transcripts, threads };
  }

  /** The prompt on a row's screen; a screen that couldn't be read keeps the last one seen. */
  private readPrompt(sid: string, screen: string | undefined): Question | null {
    if (screen === undefined) return this.questions.get(sid) ?? null;
    const question = parseCodexQuestion(screen, this.deps.readOtherPrompt);
    if (question) this.questions.set(sid, question);
    else this.questions.delete(sid);
    return question;
  }

  private forgetPrompts(live: string[]): void {
    const keep = new Set(live);
    for (const sid of this.questions.keys()) if (!keep.has(sid)) this.questions.delete(sid);
  }

  /** `tid`: the thread it was matched with ("" when none yet), which it is continued by. */
  private liveSession(p: CodexProcess, tid: string, tr: CodexTranscript | null, asking: boolean): Session {
    return new Session({
      sid: `codex:${p.pid}`,
      name: codexName(tr?.title ?? "", p.cwd),
      cwd: p.cwd || tr?.cwd || "",
      live: true,
      status: asking ? RAW_WAITING : tr?.busy ? RAW_BUSY : RAW_IDLE,
      pid: p.pid,
      tty: p.tty,
      started: p.started,
      statusSince: tr?.busySince || p.started,
      main: tr,
      agents: [],
      agent: "codex",
      reportedWindow: tr?.window ?? 0,
      resumeId: tid,
    }, this.deps.settings);
  }

  private closedSession(sid: string, tr: CodexTranscript): Session {
    return new Session({
      sid, name: codexName(tr.title, tr.cwd), cwd: tr.cwd, live: false, status: "", pid: null, tty: "-",
      started: 0, statusSince: 0, main: tr, agents: [], agent: "codex", reportedWindow: tr.window,
    }, this.deps.settings);
  }
}

/** Like Claude Code's session names: the thread title as a short slug, else the folder's name. */
export function codexName(title: string, cwd: string): string {
  const slug = (title.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-").slice(0, 32).replace(/^-+|-+$/g, "");
  return slug || basename(cwd.replace(/\/+$/, "")) || "codex";
}
