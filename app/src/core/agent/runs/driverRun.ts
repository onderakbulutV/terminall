// A background run through the same driver a chat uses, its events turned into a run's.
import type { ChildProcess } from "node:child_process";
import { isSignInProvider, needsSignIn, signInMessage } from "@shared/agentAccounts";
import type { AgentDriver, AgentEvent, DriverFactory } from "@shared/agentHost";
import { authFailure } from "../accounts";
import { saysLimit } from "../planLimit";
import { describe } from "./approvals";
import { RunError, systemMessage } from "./errors";
import { activity, approval, message, resolved, started, type EventSink } from "./events";
import { oneLine, strip } from "./lines";
import { ProcessRun, TIMING, type RunSystem, type Timing } from "./processRun";

const LINE = 300;              // characters of an activity or an error

/** Starts the agent's process in the run's folder, for its driver. */
export type RunSpawn = (command: string, args: string[], env?: Record<string, string | undefined>) => ChildProcess;

/** An agent that can run in the background. */
export interface RunAgent {
  readonly name: string;
  readonly binary: string;
  /** Its driver, which starts the agent's process through `spawn`. */
  driver(spawn: RunSpawn): DriverFactory;
}

export class DriverRun extends ProcessRun {
  readonly agent: string;
  readonly binary: string;
  private driver: AgentDriver | null = null;
  private began = false;
  private readonly asked = new Set<string>();   // approvals still waiting
  private readonly seen = new Set<string>();    // tool calls already reported
  private tasks = 0;                            // its tasks still running in the background
  private error = "";                           // the last error it reported

  constructor(root: string, onEvent: EventSink, system: RunSystem, private readonly kind: RunAgent, timing: Timing = TIMING) {
    super(root, onEvent, system, timing);
    this.agent = kind.name;
    this.binary = kind.binary;
  }

  override async steer(text: string): Promise<boolean> {
    if (this.over || !this.driver?.steer) return false;
    return this.driver.steer(text);
  }

  async start(prompt: string): Promise<void> {
    if (!this.system.isDir(this.root)) throw new RunError(`The project folder ${this.root} doesn't exist any more.`);
    if (this.over) return;                    // stopped before it started: nothing to start
    let driver: AgentDriver;
    try {
      driver = await this.kind.driver((command, args, env) => this.spawnChild(command, args, env))(
        { cwd: this.root, ...(this.model ? { model: this.model } : {}), ...(this.effort ? { effort: this.effort } : {}),
          ...(this.resume ? { resume: this.resume } : {}), ...(this.readOnly ? { readOnly: true } : {}),
          ...(this.fence ? { fence: this.fence } : {}) },
        { root: this.root, emit: (event) => this.take(event) });
    } catch (e) {
      if (this.over) return;
      if (authFailure(e) || needsSignIn(this.lastWords())) this.signedOut();
      if (!this.proc) {
        if (this.awaitsSignIn && isSignInProvider(this.agent)) throw new RunError(signInMessage(this.agent), this.agent);
        throw e instanceof RunError ? e : new RunError(`${this.binary} couldn't be started: ${systemMessage(e)}`);
      }
      // a process runs already: the run ends like any, so its folder is free only once it has
      await this.finish(false, "", oneLine(`${this.binary} couldn't start: ${systemMessage(e)}`, LINE));
      return;
    }
    this.driver = driver;
    if (this.over) driver.close();
    else driver.send(prompt);
  }

  reply(approvalId: string, allow: boolean, why?: string): boolean {
    if (!this.driver || !this.asked.has(approvalId)) return false;
    this.driver.answer(approvalId, allow, why);
    return true;
  }

  protected release(): void {
    this.driver?.close();
    super.release();
  }

  private take(event: AgentEvent): void {
    if (this.over) return;
    switch (event.type) {
      case "session":
        if (!this.began) this.onEvent(started(event.sessionId));
        this.began = true;
        return;
      case "reply":
        if (!event.live && strip(event.text)) this.onEvent(message(strip(event.text)));
        return;
      case "tool":
        if (this.seen.has(event.id)) return;
        this.seen.add(event.id);
        this.onEvent(activity(oneLine(event.summary ? `${event.tool}: ${event.summary}` : event.tool, LINE)));
        return;
      case "permission": {
        this.asked.add(event.id);
        const asked = describe(event.action, this.system.home);
        this.onEvent(approval(event.id, asked.kind, asked.title, asked.detail, asked));
        return;
      }
      case "permission.answered":
        if (this.asked.delete(event.id)) this.onEvent(resolved(event.id));
        return;
      case "note":
        if (event.limited) this.planUsedUp();
        if (event.limited && event.tone === "info") {      // it would wait for hours: the agent decides what happens meanwhile
          void this.finish(false, "", "its plan is used up.");
          return;
        }
        if (event.tone !== "error") return;
        if (event.signIn) this.signedOut();
        this.error = event.text;
        return;
      case "tasks":
        this.tasks = event.running;
        return;
      case "subagent":
      case "subagent.step":
      case "usage":
        this.onEvent(event);
        return;
      case "turned.down":
        this.onEvent(activity(oneLine(`its reviewer turned down ${event.what}: ${event.why}`, LINE)));
        return;
      case "turn.done":
        return this.turnDone(event);
      case "ended": {
        const last = this.lastWords();
        if (needsSignIn(last)) this.signedOut();
        if (saysLimit(last)) this.planUsedUp();
        const why = this.error || `${this.binary} ended.`;
        void this.finish(false, "", oneLine(last && !why.includes(last) ? `${why} (${last})` : why, LINE));
        return;
      }
      default:
        return;
    }
  }

  private turnDone(event: Extract<AgentEvent, { type: "turn.done" }>): void {
    const ok = event.status === "completed";
    if (ok && this.tasks) {
      // a task it started still runs; it answers in a turn of its own when that ends
      this.onEvent(activity(`waits for ${this.tasks} background task${this.tasks !== 1 ? "s" : ""} it started`));
      return;
    }
    if (!ok && event.status === "failed" && (event.signIn || needsSignIn(event.error ?? ""))) this.signedOut();
    if (!ok && event.limited) this.planUsedUp();
    // a sign-in already noticed stays the reason: finish() says it, whatever error the turn ends with
    const error = ok ? "" : oneLine(event.error || this.error || `the turn ${event.status}`, LINE);
    void this.finish(ok, ok ? strip(event.answer ?? "") : "", error);
  }
}
