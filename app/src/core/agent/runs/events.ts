// What every background run has in common: the events it reports and the three things terminALL can do with it
// (start, answer an approval, stop). Each coding agent speaks its own protocol; its driver and a DriverRun turn it
// into these events, so nothing else in terminALL knows the difference.
//
// A run is a coding agent working without a window, started by terminALL in a project folder with one prompt. It
// asks terminALL (and so the user) before anything its own settings don't already allow, and it ends by itself
// when its turn is over.
import type { Fence } from "@shared/agentHost";
import type { UsageReport } from "../planUsage";
import type { SubAgentStatus } from "@shared/agentHost";
import type { ModelProvider } from "@shared/agentModels";
import type { Checked } from "./approvals";

/** The agent's own id for this conversation (its record on disk). */
export interface Started {
  type: "started";
  session: string;
}

/** What it is doing now: a command, a file it edits. */
export interface Activity {
  type: "activity";
  text: string;
}

/** Something it wrote to the user. */
export interface Message {
  type: "message";
  text: string;
}

/** A request the user decides on. */
export interface Approval {
  type: "approval";
  id: string;                  // what answer() takes
  kind: string;                // "command", "file change", or the tool's name
  title: string;               // one line: what it wants to do
  detail: string;              // the full command or change, shown before the user decides
  command?: string;            // the whole command, when the detail had to be cut
  cwd?: string;                // the folder the agent said the command runs in
  unfenced?: boolean;          // it asks to run outside the fence (fence.ts)
}

/** An approval that no longer waits (answered, or withdrawn by the agent). */
export interface Resolved {
  type: "resolved";
  id: string;
}

/** The run is over, and what it started was ended first (so this comes after the processes, not before).
 *  leftover: the processes still alive after it was forced to stop (none, nearly always). unverified: the
 *  processes it started couldn't be listed when it ended, so whether they all have is unknown (leftover then
 *  holds only the ones that were known). */
export interface Finished {
  type: "finished";
  ok: boolean;                 // its turn completed (not failed, interrupted or stopped)
  answer: string;              // its final answer ("" when there is none)
  error: string;
  leftover: number[];
  unverified: boolean;
  /** It failed because this agent's sign-in is needed (`error` is then the safe message). */
  signIn?: ModelProvider;
  /** It failed because this agent's plan is used up. */
  limited?: true;
}

/** One of the run's own sub-agents, started or ended, with its task and model; and a step it took. */
export interface SubAgent {
  type: "subagent";
  id: string;
  task: string;
  model: string;
  effort?: string;
  status: SubAgentStatus;
}
export interface SubAgentStep {
  type: "subagent.step";
  id: string;
  text: string;
}

/** How much of one of the plan's usage windows the run's CLI says is used. */
export type Usage = { type: "usage" } & UsageReport;

export type RunEvent = Started | Activity | Message | Approval | Resolved | Finished | SubAgent | SubAgentStep | Usage;

/** Where a run reports its events. It is called from the run's own callbacks and must not throw. */
export type EventSink = (event: RunEvent) => void;

export const started = (session: string): Started => ({ type: "started", session });
export const activity = (text: string): Activity => ({ type: "activity", text });
export const message = (text: string): Message => ({ type: "message", text });
export const approval = (id: string, kind: string, title: string, detail = "", more: Checked = {}): Approval =>
  ({ type: "approval", id, kind, title, detail, ...(more.command ? { command: more.command } : {}), ...(more.cwd ? { cwd: more.cwd } : {}),
    ...(more.unfenced ? { unfenced: true } : {}) });
export const resolved = (id: string): Resolved => ({ type: "resolved", id });
export const finished = (ok: boolean, answer: string, error = "", leftover: number[] = [], unverified = false,
  signIn?: ModelProvider, limited = false): Finished =>
  ({ type: "finished", ok, answer, error, leftover, unverified, ...(signIn ? { signIn } : {}), ...(limited ? { limited } : {}) });

/** A run of one coding agent on one prompt. */
export interface BackgroundRun {
  readonly agent: string;      // "claude" / "codex" / "grok"
  readonly root: string;       // the project folder it works in
  /** The model it runs with, for this run only ("" its own default); set before start(). */
  model?: string;
  /** How hard it thinks ("high", "xhigh", "max"; "" its own default); set before start(). */
  effort?: string;
  /** The session it continues (an earlier run's Started session; "" a new one); set before start(). */
  resume?: string;
  /** It may only read: Codex runs in its read-only sandbox, and Claude Code without its file editing tools; set
   *  before start(). */
  readOnly?: boolean;
  /** Set when it works without you; set before start(). */
  fence?: Fence;
  /** Environment variables its processes get besides their own; set before start(). */
  env?: Record<string, string>;

  /** Starts the agent in `root` with this prompt. Rejects with a RunError when it can't. */
  start(prompt: string): Promise<void>;

  /** The user's decision on an Approval. False when nothing waits under that id. */
  answer(approvalId: string, allow: boolean, why?: string): boolean;

  /** The developer's words for the turn under way; false when it can't take them. */
  steer(text: string): Promise<boolean>;

  /** Ends the run now and resolves once its processes have ended or were forced to (the Finished event, ok=false,
   *  comes before it resolves unless the run was already ending by itself). Safe to call during start(): the
   *  process is then never started, or ended at once. */
  stop(): Promise<void>;

  /** The processes of a finished run that are still alive (they outlived even being forced to stop). */
  leftover(): number[];

  /** Whether the processes a finished run started couldn't be listed when it ended: what it left running is then
   *  unknown, and stays so (once it has ended, what it started is no longer below it). */
  unverified(): boolean;
}
