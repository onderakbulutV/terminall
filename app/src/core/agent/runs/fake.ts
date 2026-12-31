// Runs that start nothing: FakeRun for tests (they push events by hand) and DemoRun for the demo (a short scripted
// run with one approval). Neither touches a process, a terminal or the agents' records.
import { REPORT_CLOSE, REPORT_OPEN } from "../protocol";
import { pyDumps } from "../text";
import { READ_ONLY_RULE } from "../types";
import { activity, approval, finished, message, resolved, started, type BackgroundRun, type EventSink, type RunEvent } from "./events";

export const DEMO_PACE = 2.5;          // seconds between the demo run's steps
const CLEANUP_WAIT = 10;               // seconds stop() waits for a fake cleanup at most

/** cleanup: when set, stop() waits for it before its run is over (its processes still ending); left: the
 *  processes it says outlived being stopped, until a test empties the list; unsure: that what it started
 *  couldn't be listed when it was stopped. */
export class FakeRun implements BackgroundRun {
  fence?: { write: string[] };
  prompt: string | null = null;
  model = "";
  effort = "";
  resume = "";
  readOnly = false;
  env: Record<string, string> = {};
  answers: [string, boolean][] = [];
  stopped = false;
  over = false;
  waiting = new Set<string>();
  cleanup: Promise<void> | null = null;
  left: number[] = [];
  unsure = false;

  constructor(
    readonly root: string,
    protected readonly onEvent: EventSink,
    readonly agent = "claude",
  ) {}

  async start(prompt: string): Promise<void> {
    if (!this.stopped) this.prompt = prompt;
  }

  /** Reports an event as the agent would (a second Finished is dropped). */
  emit(event: RunEvent): void {
    if (event.type === "approval") this.waiting.add(event.id);
    if (event.type === "finished") {
      if (this.over) return;
      this.over = true;
    }
    this.onEvent(event);
  }

  leftover(): number[] {
    return [...this.left];
  }

  unverified(): boolean {
    return this.unsure;
  }

  /** What the developer told it while it worked. */
  steered: string[] = [];
  steerable = true;
  /** What it was told with each denial. */
  told: string[] = [];

  steer(text: string): Promise<boolean> {
    if (!this.steerable) return Promise.resolve(false);
    this.steered.push(text);
    return Promise.resolve(true);
  }

  answer(approvalId: string, allow: boolean, why = ""): boolean {
    if (!allow) this.told.push(why);
    if (!this.waiting.has(approvalId)) return false;
    this.waiting.delete(approvalId);
    this.answers.push([approvalId, allow]);
    this.onEvent(resolved(approvalId));
    return true;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.cleanup) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([this.cleanup, new Promise<void>((resolve) => (timer = setTimeout(resolve, CLEANUP_WAIT * 1000)))]);
      clearTimeout(timer);
    }
    this.emit(finished(false, "", "Stopped.", [...this.left], this.unsure));
  }
}

export const DEMO_PLAN = "Plan (demo): 1. In src/api/client.ts, catch a response with status 429 and read its Retry-After " +
  "header. 2. Wait that many seconds, at most 60, then send the same request once more. 3. Don't retry a " +
  "second time: a second 429 shows the error as it does today. 4. Add tests in src/api/client.test.ts for a " +
  "429 with and without Retry-After, and for a second 429.";

/** Calls `fn` after `seconds`. */
export type Schedule = (seconds: number, fn: () => void) => void;

export interface DemoOptions {
  pace?: number;
  /** The report an agent's step asks for, added to the answer when it does (simReport by default). */
  report?: (prompt: string, summary: string) => string;
  schedule?: Schedule;
}

/** What a demo session adds to its answer when an agent's step asks for a report (demo.py's sim_report). */
export function simReport(prompt: string, summary: string): string {
  if (!prompt.includes(REPORT_OPEN)) return "";
  const report = { status: "done", summary, changes: [], checks: ["Nothing was run — this is the demo."], questions: [] };
  return `\n\n${REPORT_OPEN}${pyDumps(report)}${REPORT_CLOSE}`;
}

const timers: Schedule = (seconds, fn) => {
  setTimeout(fn, seconds * 1000).unref();
};

/** Reads around, asks to run the tests, and answers once the user has decided. */
export class DemoRun extends FakeRun {
  private readonly pace: number;

  constructor(root: string, onEvent: EventSink, agent = "claude", private readonly options: DemoOptions = {}) {
    super(root, onEvent, agent);
    this.pace = options.pace ?? DEMO_PACE;
  }

  override async start(prompt: string): Promise<void> {
    void super.start(prompt);
    this.later(0.5, started(`demo-${this.agent}-run`));
    this.later(this.pace, activity("Read README.md"));
    this.later(this.pace * 2, message("I'll make the change, then run the tests."));
    this.later(this.pace * 3, approval("demo-1", "command", "run npm test", "$ npm test"));
  }

  override answer(approvalId: string, allow: boolean, why = ""): boolean {
    if (!super.answer(approvalId, allow, why)) return false;
    if (this.readOnly) {                                               // a read-only helper: it read, and says what it found
      this.later(this.pace, activity("Read the last commit"));
      this.later(this.pace * 2, finished(true, "Read the last commit (demo): the change keeps to the plan. One thing to check: "
        + "the retry waits up to 60 seconds without a test for a missing Retry-After header."));
    } else if (allow && (this.prompt ?? "").includes(READ_ONLY_RULE)) {      // an agent's planner: a plan, nothing changed
      this.later(this.pace, activity("runs npm test"));
      this.later(this.pace * 2, finished(true, DEMO_PLAN + this.report("Wrote the plan (demo).")));
    } else if (allow) {
      this.later(this.pace, activity("runs npm test"));
      this.later(this.pace * 2, finished(true, "Done: the change is in and all 42 tests pass." +
        this.report("Made the change; all 42 tests pass (demo).")));
    } else {
      this.later(this.pace, finished(true, "Done: the change is in. I didn't run the tests, as you asked." +
        this.report("Made the change; the tests weren't run (demo).")));
    }
    return true;
  }

  /** The report an agent's step asks for (protocol.ts), when it does. */
  private report(summary: string): string {
    return (this.options.report ?? simReport)(this.prompt ?? "", summary);
  }

  private later(seconds: number, event: RunEvent): void {
    (this.options.schedule ?? timers)(seconds, () => {
      if (!this.stopped) this.emit(event);
    });
  }
}
