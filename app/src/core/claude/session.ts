// A Claude Code (or Codex) session: its live process record, its transcripts, and what it is doing right now.
import type { AgentId } from "@shared/agents";
import { crc32 } from "node:zlib";
import { fmtDur, oneLine, roundHalfEven } from "@shared/format";
import type { CoreSettings } from "../settings";
import type { ToolEvent, Transcript } from "./transcript";

/** The status shown for a row. */
export type Status = "working" | "input?" | "idle" | "closed";
export const STATUS_ORDER: Record<Status, number> = { working: 0, "input?": 1, idle: 2, closed: 3 };

/** Raw statuses Claude Code writes to ~/.claude/sessions/<pid>.json. "shell" (since 2.1.326): the turn is
 *  over, but a background shell command still runs. */
export const RAW_BUSY = "busy";
export const RAW_IDLE = "idle";
export const RAW_WAITING = "waiting";
export const RAW_SHELL = "shell";

const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);
const STANDARD_CONTEXT = 200_000;
const LARGE_CONTEXT = 1_000_000;

export interface Activity {
  status: Status;
  doing: string;
}

/** The estimated context window. Transcripts don't record it: a setting wins, then a 1M-context model
 *  ("[1m]"), then any context already seen above the standard size. */
export function contextWindow(model: string, peak: number, large: boolean, settings: CoreSettings): number {
  if (settings.contextWindow) return settings.contextWindow;
  if (large || (model || "").includes("[1m]") || peak > STANDARD_CONTEXT) return LARGE_CONTEXT;
  return STANDARD_CONTEXT;
}

export interface SessionInit {
  sid: string;
  name: string;
  cwd: string;
  live: boolean;
  status: string;            // the raw status (RAW_*), empty when not live
  pid: number | null;
  tty: string;
  started: number;
  statusSince: number;
  main: Transcript | null;
  agents: Transcript[];
  largeContext?: boolean;    // Claude Code's settings choose a 1M-context model ("opus[1m]")
  agent?: AgentId;
  /** Codex writes its context window down; Claude Code doesn't. */
  reportedWindow?: number;
  /** What its agent says it does or waits for, in its own words. */
  saying?: string;
  /** The id its agent continues it by, when it isn't its sid (a running Codex session's thread). */
  resumeId?: string;
  /** A background job Claude Code runs on its own (often started from another session, whose name it takes). */
  background?: boolean;
  /** A background job's id, as `claude stop` takes it. */
  jobId?: string;
}

export class Session {
  readonly sid: string;
  name: string;
  cwd: string;
  live: boolean;
  status: string;
  pid: number | null;
  tty: string;
  started: number;
  statusSince: number;
  main: Transcript | null;
  agents: Transcript[];
  largeContext: boolean;
  agent: AgentId;
  reportedWindow: number;
  readonly saying: string;
  /** The id its agent continues it by ("" when not known): Claude Code's session id, Codex's thread id. */
  readonly resumeId: string;
  /** A background job Claude Code runs on its own, not a session in a terminal. */
  readonly background: boolean;
  /** A background job's id ("" for any other session). */
  readonly jobId: string;

  constructor(init: SessionInit, private readonly settings: CoreSettings) {
    this.sid = init.sid;
    this.name = init.name;
    this.cwd = init.cwd;
    this.live = init.live;
    this.status = init.status;
    this.pid = init.pid;
    this.tty = init.tty;
    this.started = init.started;
    this.statusSince = init.statusSince;
    this.main = init.main;
    this.agents = init.agents;
    this.largeContext = init.largeContext ?? false;
    this.agent = init.agent ?? "claude";
    this.reportedWindow = init.reportedWindow ?? 0;
    this.saying = oneLine(init.saying ?? "", 120);
    this.background = init.background ?? false;
    this.jobId = init.jobId ?? "";
    this.resumeId = init.resumeId ?? (this.agent === "codex" ? (init.sid.startsWith("codex:") && !/^codex:\d+$/.test(init.sid) ? init.sid.slice(6) : "") : init.sid);
  }

  get transcripts(): Transcript[] {
    return this.main ? [this.main, ...this.agents] : [...this.agents];
  }

  get title(): string {
    return this.main?.title ?? "";
  }

  get lastTs(): number {
    return Math.max(0, ...this.transcripts.map((t) => t.lastTs));
  }

  get model(): string {
    return this.main?.model ?? "";
  }

  get color(): string {
    const colors = this.settings.sessionColors;
    return colors[crc32(this.sid) % colors.length];
  }

  get isBusy(): boolean {
    return this.live && this.status === RAW_BUSY;
  }

  /** Tokens in the main conversation's context now, and the window's estimated size; zeros when unknown. */
  context(): { used: number; window: number } {
    if (!this.main || !this.main.context) return { used: 0, window: 0 };
    const window = this.reportedWindow || contextWindow(this.model, this.main.contextPeak, this.largeContext, this.settings);
    return { used: this.main.context, window };
  }

  contextPercent(): number | null {
    const { used, window } = this.context();
    return window ? roundHalfEven((used * 100) / window) : null;
  }

  /** While working: seconds since anything was written to its transcripts (subagents included). */
  quietFor(now: number): number {
    return this.isBusy ? Math.max(0, now - Math.max(this.lastTs, this.statusSince)) : 0;
  }

  /** Working, but silent for a while with no tool or subagent it could be waiting on. A long tool (a test
   *  suite, a build) is not stuck: activity() reports it on its own. */
  isStuck(now: number): boolean {
    if (this.quietFor(now) < this.settings.stuckMinutes * 60) return false;
    if (this.saying || this.transcripts.some((t) => t.pending.size)) return false;
    return !this.agents.some((a) => a.agentRunning(now));
  }

  /** Cost, output tokens and total tokens of its messages from `since` until `until`, subagents included. */
  totals(since = 0, until = Infinity): { cost: number; output: number; total: number } {
    let cost = 0, output = 0, total = 0;
    for (const t of this.transcripts) {
      for (const m of t.msgs.values()) {
        if (since <= m.ts && m.ts < until) {
          cost += m.cost;
          output += m.output;
          total += m.total;
        }
      }
    }
    return { cost, output, total };
  }

  events(): ToolEvent[] {
    return this.transcripts.flatMap((t) => t.events).sort((a, b) => a.ts - b.ts);
  }

  /** What it is doing, in one line, with the status shown for it. */
  activity(now: number): Activity {
    if (!this.live) return { status: "closed", doing: oneLine(this.title || this.main?.lastPrompt || "", 80) };
    const subagent = this.subagentActivity(now);
    if (subagent) return subagent;
    const pending = this.transcripts.flatMap((t) => [...t.pending.values()]).sort((a, b) => a.ts - b.ts);
    const last = pending[pending.length - 1];
    if (this.status === RAW_BUSY) return this.busyActivity(now, last);
    if (this.status === RAW_WAITING) {
      if (this.saying) return { status: "input?", doing: `waiting for your answer · ${this.saying}` };
      return { status: "input?", doing: last ? `waiting for your answer · ${last.tool}: ${last.text}` : "waiting for your answer" };
    }
    if (this.status === RAW_SHELL) return { status: "idle", doing: "⤷ a background command is running" };
    if (last && now - last.ts < 3600) return { status: "input?", doing: `${last.tool}: ${last.text}` };
    return { status: "idle", doing: "waiting for input" };
  }

  private busyActivity(now: number, last: ToolEvent | undefined): Activity {
    if (this.saying) return { status: "working", doing: this.saying };
    const quiet = this.quietFor(now) >= this.settings.stuckMinutes * 60;
    if (last) {
      const from = last.agent ? "⤷ agent · " : "";
      if (quiet) return { status: "working", doing: `⏳ ${from}${last.tool} running for ${fmtDur(now - last.ts)}: ${last.text}` };
      return { status: "working", doing: `${from}${last.tool}: ${last.text}` };
    }
    if (this.isStuck(now)) {
      return { status: "working", doing: `⚠ no output for ${fmtDur(this.quietFor(now))} — it may be stuck (/interrupt stops it)` };
    }
    return { status: "working", doing: this.main?.lastKind === "text" ? "writing reply…" : "thinking…" };
  }

  /** While the session only waits on running subagents, say so instead of "writing reply…". */
  private subagentActivity(now: number): Activity | null {
    if (this.status !== RAW_BUSY && this.status !== RAW_IDLE) return null;
    const running = this.agents.filter((a) => a.agentRunning(now)).sort((a, b) => a.lastTs - b.lastTs);
    const mainPending = [...(this.main?.pending.values() ?? [])].filter((e) => !SUBAGENT_TOOLS.has(e.tool));
    if (!running.length || mainPending.length) return null;
    const newest = running[running.length - 1];
    const what = running.length > 1
      ? `${running.length} subagents (${running.map((a) => a.desc || "subagent").join(", ")})`
      : newest.desc || "subagent";
    const current = [...newest.pending.values()].sort((a, b) => a.ts - b.ts);
    const tool = current[current.length - 1];
    const tail = tool ? ` · ${tool.tool}: ${tool.text}` : "";
    return this.status === RAW_BUSY
      ? { status: "working", doing: `⤷ waiting for subagent: ${what}${tail}` }
      : { status: "idle", doing: `⤷ subagent running in background: ${what}${tail}` };
  }
}
