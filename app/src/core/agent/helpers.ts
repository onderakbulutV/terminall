// Read-only helpers: up to two steps that run at the same time as an agent's step that changes files, each for one
// of its read-only sub-agents, in a background run that may only read (Codex's read-only sandbox, Claude Code
// without its editing tools, every request it asks answered no) and in its own copy of the branch's last commit.
// What they answer reaches the supervisor as data before its next decision; a helper that changed files anyway has
// its answer left out. They never hold the folder the step works in, never resume a session and never commit.
import type { BackgroundRun, RunEvent } from "./runs/events";
import type { UsageReport } from "./planUsage";
import type { HelperTrees } from "./helperTrees";
import { MAX_HELPERS } from "./protocol";

/** Characters of a helper's answer the supervisor is told. */
export const HELPER_KEPT = 4000;

/** What a helper is told about its copy. */
export function helperCopyRule(branch: string): string {
  const where = branch ? `the branch ${branch} at its last commit` : "the project's last commit";
  return `You work in a read-only copy of ${where}: it has none of the uncommitted work, installed packages or ignored `
    + "files such as .env, so read and review the code; don't install anything or run its tests.";
}

/** Why a sub-agent can't be a helper beside a step of `writer` ("" when it can). `taken`: the helpers already chosen. */
export function helperProblem(slot: { id: string; readOnly: boolean; keepsPlan: boolean; worker: string } | null, writer: string,
  taken: readonly string[]): string {
  if (!slot) return "it names no sub-agent of this agent";
  if (!slot.readOnly) return `${slot.id} may change files, and only a read-only sub-agent can help beside a step`;
  if (slot.keepsPlan) return `${slot.id} keeps the plan, which only its own step changes`;
  if (slot.id === writer || taken.includes(slot.id)) return `${slot.id} already works in this round`;
  if (slot.worker !== "claude" && slot.worker !== "codex") return `${slot.id}'s kind of worker can't run read-only`;
  return "";
}

/** How long a helper may run when no step time limit is set (minutes). */
export const HELPER_MINUTES = 20;

export interface HelperTask {
  slot: string;
  label: string;
  worker: "claude" | "codex";
  goal: string;
  prompt: string;
  model?: string;
  effort?: string;
}

export type HelperState = "starting" | "running" | "done" | "failed";

export interface HelperView {
  round: number;
  slot: string;
  label: string;
  worker: "claude" | "codex";
  goal: string;
  state: HelperState;
  note: string;
}

export interface HelpersOptions {
  create(agent: string, root: string, onEvent: (event: RunEvent) => void): BackgroundRun;
  trees: HelperTrees;
  /** The step time limit in minutes (0: HELPER_MINUTES). */
  minutes?: () => number;
  /** What a helper found, for the agent's supervisor (its round, who, and the answer or why there is none). */
  answered(mid: string, round: number, helper: HelperView, answer: string): void;
  /** What a helper's run said about the plan's usage. */
  usage?(report: UsageReport): void;
}

interface Going {
  view: HelperView;
  run: BackgroundRun | null;
  done: Promise<void>;
  timer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
}

export class Helpers {
  private readonly going = new Map<string, Going[]>();     // agent id -> its round's helpers
  private readonly started = new Set<string>();            // the sessions their runs started (not yours to be told about)

  constructor(private readonly options: HelpersOptions) {}

  /** Starts the helpers of an agent's round, each in a copy of `ref` in `root`. */
  start(mid: string, round: number, root: string, ref: string, tasks: readonly HelperTask[]): void {
    const list = tasks.slice(0, MAX_HELPERS).map((task, i) => {
      const g: Going = { view: { round, slot: task.slot, label: task.label, worker: task.worker, goal: task.goal, state: "starting", note: "" },
        run: null, done: Promise.resolve(), timer: null, stopped: false };
      g.done = this.one(mid, round, root, ref, task, `${mid}-r${round}-${i + 1}`.replace(/[^A-Za-z0-9._-]/g, "-"), g);
      return g;
    });
    this.going.set(mid, list);
  }

  /** The sessions the helpers' runs started. */
  sessions(): ReadonlySet<string> {
    return this.started;
  }

  /** The agent still has helpers at work. */
  running(mid: string): boolean {
    return (this.going.get(mid) ?? []).some((g) => g.view.state === "starting" || g.view.state === "running");
  }

  view(mid: string): HelperView[] {
    return (this.going.get(mid) ?? []).map((g) => ({ ...g.view }));
  }

  /** Forgets the agent's helpers that have ended (a new round without helpers). */
  clear(mid: string): void {
    if (!this.running(mid)) this.going.delete(mid);
  }

  /** Stops every helper (terminALL is closing). */
  async stopAll(): Promise<void> {
    await Promise.all([...this.going.keys()].map((mid) => this.stop(mid)));
  }

  /** Stops the agent's helpers and forgets them. */
  async stop(mid: string): Promise<void> {
    const list = this.going.get(mid) ?? [];
    for (const g of list) {
      g.stopped = true;
      await g.run?.stop().catch(() => undefined);
    }
    await Promise.all(list.map((g) => g.done));
    this.going.delete(mid);
  }

  /** Resolves when every helper has ended (for tests and shutdown). */
  async settled(mid: string): Promise<void> {
    await Promise.all((this.going.get(mid) ?? []).map((g) => g.done));
  }

  private async one(mid: string, round: number, root: string, ref: string, task: HelperTask, name: string, g: Going): Promise<void> {
    const { trees } = this.options;
    let path = "";
    let answer = "";
    let ok = false;
    let error = "";
    try {
      // the branch once its step created it; until then the commit the project is at
      path = ref ? await trees.make(root, ref, name).catch(() => trees.make(root, "HEAD", name)) : await trees.make(root, "HEAD", name);
      if (g.stopped) throw new Error("It was stopped.");
      const ended = new Promise<void>((resolve) => {
        const run = this.options.create(task.worker, path, (event) => {
          if (event.type === "started") this.started.add(event.session);
          if (event.type === "usage") {
            const { type: _type, ...report } = event;
            this.options.usage?.(report);
          }
          if (event.type === "approval") run.answer(event.id, false);       // it may only read: nothing it asks is allowed
          else if (event.type === "finished") {
            ok = event.ok;
            answer = event.answer;
            error = error || event.error;                                   // a time limit keeps its own reason
            resolve();
          }
        });
        run.readOnly = true;
        if (task.model) run.model = task.model;
        if (task.effort) run.effort = task.effort;
        g.run = run;
        g.view.state = "running";
        const minutes = this.options.minutes?.() || HELPER_MINUTES;
        g.timer = setTimeout(() => {
          error = `It ran longer than ${minutes} minutes.`;
          void run.stop().catch(() => undefined);
        }, minutes * 60_000);
        run.start(task.prompt).catch((e: unknown) => {
          error = e instanceof Error ? e.message : String(e);
          resolve();
        });
      });
      await ended;
      if (g.timer) clearTimeout(g.timer);
      if (ok && await trees.changed(path)) {
        ok = false;
        error = "It changed files in its read-only copy, so its answer is left out.";
      }
    } catch (e) {
      error = error || (e instanceof Error ? e.message : String(e));
    } finally {
      if (path) await trees.remove(root, path).catch(() => undefined);
    }
    if (g.stopped) {
      g.view = { ...g.view, state: "failed", note: "Stopped." };
      return;
    }
    g.view = ok && answer.trim() ? { ...g.view, state: "done", note: "" }
      : { ...g.view, state: "failed", note: error || "It ended without an answer." };
    this.options.answered(mid, round, { ...g.view }, ok ? answer : "");
  }
}
