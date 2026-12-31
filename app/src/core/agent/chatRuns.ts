// Background runs: a card given to a coding agent that works without a window. terminALL is where the user sees
// and answers it. One run per folder, held from before it starts until its processes have ended: two runs
// in one folder would edit the same files and switch branches under each other.
import type { Fence } from "@shared/agentHost";
import type { UsageReport } from "./planUsage";
import { shortPath } from "@shared/format";
import type { Json } from "../json";
import type { Snapshot } from "../git/snapshot";
import { folderKey, type ChatWorld, type RunGit } from "./chatWorld";
import { agentLabel, ASKING, BLOCKED, DELIVERED, FAILED, RUNNING, SUB_AGENTS, SUB_STEPS, workFolder, type Card } from "./drafts";
import { portEnv } from "./portBlocks";
import { RunError, type BackgroundRun, type Finished, type RunEvent, type Runner, type SubAgent, type SubAgentStep } from "./runs";
import { runChangesOf } from "./runChangesSummary";

export const RUN_LOG = 40;          // entries of a background run's activity kept on its card
export const DENIALS_IN_A_ROW = 3;  // a run whose requests are denied this often in a row is stopped
export const DENIALS_PER_RUN = 10;  // … or this often in all
const TOLD_WHY = 3;                 // times as many when it was told why and can go on another way
export const STOP_ALL_WAIT = 10;    // seconds closing terminALL waits for every run's processes

/** A folder held by one run. attempt: which start of that card (a late event of an earlier one frees nothing). */
export interface Hold {
  card: string;
  attempt: number;
  run: BackgroundRun | null;          // null while it is being created
  leftover: boolean;                  // the run is over but some of its processes outlived being stopped
  unverified: boolean;                // ...or whether they all ended couldn't be checked (held while terminALL runs)
  why?: string;                       // terminALL itself holds it, for this
}

/** What the runs need from the chat. */
export interface RunHost {
  readonly world: ChatWorld;
  readonly runner: Runner;
  readonly git: RunGit;
  readonly home: string;
  clock(): number;
  find(cardId: string): Card | undefined;
  save(): void;
  /** Something the user must hear about: a question, or the run's end. */
  notice(kind: "approval" | "finished", card: Card): void;
  /** What a run's CLI said about the plan's usage. */
  usage?(report: UsageReport): void;
  /** A run ended because this agent's plan is used up. */
  limited?(agent: string): void;
  /** The fence of a step that works without you; null when you answer what it asks. */
  fence?(card: Card, root: string): Fence | null;
}

export class BackgroundRuns {
  readonly runs = new Map<string, BackgroundRun>();      // card id -> its run, while it works
  readonly held = new Map<string, Hold>();               // folder (folderKey) -> the run that holds it
  readonly stopping = new Set<string>();                 // card ids whose run the user stopped
  private readonly ending = new Map<string, Promise<void>>();   // card id -> its end being recorded
  private attempts = 0;

  constructor(private readonly host: RunHost) {}

  /** Starts an approved card's run; resolves to the card's state. */
  async start(card: Card): Promise<string> {
    const { host } = this;
    const t = card.target!;
    const root = workFolder(card);
    const name = agentLabel(t.agent);
    if (card.approved !== card.binding()) return this.refuse(card, "The prompt changed after approval — approve it again.");
    this.releaseEnded();
    const key = folderKey(root);
    const hold = this.held.get(key);
    if (hold) return this.refuse(card, this.heldReason(hold, root));
    // held from here: a second approval for this folder, at the same moment, is refused above
    const attempt = ++this.attempts;
    this.held.set(key, { card: card.id, attempt, run: null, leftover: false, unverified: false });
    this.stopping.delete(card.id);
    card.stoppedAt = 0;
    card.deniedInRow = card.deniedInRun = 0;
    card.stopWhy = "";
    card.sentText = card.prompt();
    card.sendingText = "";
    card.sentAt = host.clock();
    card.runSession = "";
    card.runAnswer = "";
    card.runLog = [];
    card.runSubs = [];
    card.runApprovals = [];
    card.runStart = { at: host.clock(), git: null };      // a new attempt: the last one's changes make way
    card.runChanges = {};
    card.signIn = "";
    card.limited = false;
    card.setState(RUNNING, `Starting ${name} in the background in ${this.short(root)}…`, host.clock());
    host.save();                                         // saved before it starts: a restart then knows it ran
    const before = await this.snapshot(root);          // how the worktree stands before anything starts
    card.runStart = { at: card.runStart.at ?? host.clock(), git: before as unknown as Json | null };
    try {
      // an agent's step may run with the model it chose, when it goes to that kind of worker
      const run = host.runner.create(t.agent, root, (event) => this.onEvent(card, event, attempt),
        card.model && (!card.agent || card.agent === t.agent) ? card.model : "", card.effort);
      if (card.ports) run.env = portEnv(card.ports);
      const fence = host.fence?.(card, root);
      if (fence) run.fence = fence;
      if (card.resume) run.resume = card.resume;        // its sub-agent's last session goes on
      if (this.stopping.has(card.id)) return this.stoppedBeforeStart(card, key, attempt);   // stopped while set up
      this.runs.set(card.id, run);
      this.held.get(key)!.run = run;
      await run.start(card.sentText);
    } catch (e) {
      if (!(e instanceof RunError)) throw e;
      if (this.heldBy(card.id, attempt)) this.runs.delete(card.id);   // nothing was started: the folder is free
      this.release(key, attempt);
      this.stopping.delete(card.id);
      card.runStart = {};
      card.runChanges = {};
      card.signIn = e.signIn ?? "";
      card.setState(FAILED, e.message, host.clock());
      host.save();
    }
    return card.state;
  }

  private refuse(card: Card, why: string): string {
    card.setState(BLOCKED, why, this.host.clock());
    this.host.save();
    return card.state;
  }

  /** Holds a folder while terminALL itself works in it; gives it back, or null when a run has it. */
  reserve(root: string, why: string): (() => void) | null {
    this.releaseEnded();
    const key = folderKey(root);
    if (this.held.has(key)) return null;
    const attempt = ++this.attempts;
    this.held.set(key, { card: "", attempt, run: null, leftover: false, unverified: false, why });
    return () => this.release(key, attempt);
  }

  private heldReason(hold: Hold, root: string): string {
    if (hold.why) return `terminALL is working in ${this.short(root)} (${hold.why}) — approve this one again when that is done.`;
    const busy = this.host.find(hold.card);
    const who = busy ? `${busy.project}, step or card started earlier` : "a card removed since";
    const where = this.short(root);
    if (hold.unverified) {
      return `terminALL couldn't check that the processes a background run in ${where} (${who}) started have all `
        + "ended, so the folder stays reserved while terminALL runs.";
    }
    if (hold.leftover) {
      return `A stopped background run in ${where} (${who}) left processes that are still running — approve this one `
        + "again once they have ended.";
    }
    return `Another background run is working in ${where} (${who}) — approve this one again when it has finished.`;
  }

  private stoppedBeforeStart(card: Card, key: string, attempt: number): string {
    this.stopping.delete(card.id);
    this.release(key, attempt);
    card.runStart = {};                                  // nothing ran: nothing to show
    card.runChanges = {};
    card.stoppedAt = this.host.clock();
    card.setState(FAILED, "You stopped the background run before it started. Retry it or remove the card.", this.host.clock());
    this.host.save();
    return card.state;
  }

  private async snapshot(root: string): Promise<Snapshot | null> {
    try {
      return await this.host.git.snapshot(root);
    } catch {                                            // a summary that can't be taken never stops a run
      return null;
    }
  }

  private short(path: string): string {
    return shortPath(path, this.host.home);
  }

  heldBy(cardId: string, attempt: number): boolean {
    return [...this.held.values()].some((h) => h.card === cardId && h.attempt === attempt);
  }

  /** Frees a folder, if this start of a run still holds it. */
  private release(key: string, attempt: number): void {
    if (this.held.get(key)?.attempt === attempt) this.held.delete(key);
  }

  /** Frees the folders whose stopped runs left processes behind once those have ended (never one whose cleanup
   *  couldn't be checked: what such a run left is unknown). */
  releaseEnded(): void {
    for (const [key, hold] of [...this.held]) {
      if (hold.leftover && hold.run && !hold.run.unverified() && !hold.run.leftover().length) {
        this.held.delete(key);
        const card = this.host.find(hold.card);
        if (card?.note.startsWith("Cleanup incomplete")) {
          card.note = "The processes the background run left have ended since; its folder is free again.";
        }
      }
    }
  }

  /** One event of a card's run. An event of an earlier start (ended, then retried) changes nothing. */
  private onEvent(card: Card, event: RunEvent, attempt: number): void {
    if (!this.heldBy(card.id, attempt)) return;
    if (event.type === "finished") {
      const end = this.finish(card, event, attempt);
      this.ending.set(card.id, end);
      void end.finally(() => {
        if (this.ending.get(card.id) === end) this.ending.delete(card.id);
      });
      return;
    }
    const { host } = this;
    const name = card.target ? agentLabel(card.target.agent) : "The run";
    const now = host.clock();
    if (event.type === "started") {
      card.runSession = event.session;
      if (!this.stopping.has(card.id)) card.setState(RUNNING, `${name} is working in the background.`, now);
    } else if (event.type === "activity") {
      this.log(card, "activity", event.text);
      if (card.state === RUNNING && !this.stopping.has(card.id)) card.note = `${name} is working: ${event.text}`;
      return;
    } else if (event.type === "message") {
      this.log(card, "message", event.text);
      return;
    } else if (event.type === "subagent" || event.type === "subagent.step") {
      noteSubAgent(card, event);
      return;
    } else if (event.type === "usage") {
      const { type: _type, ...report } = event;
      this.host.usage?.(report);
      return;
    } else if (event.type === "approval") {
      if (this.stopping.has(card.id)) return;           // it is being stopped: nobody is asked any more
      card.runApprovals = [...card.runApprovals.filter((a) => a.id !== event.id),
        { id: event.id, kind: event.kind, title: event.title, detail: event.detail,
          ...(event.command ? { command: event.command } : {}), ...(event.cwd ? { cwd: event.cwd } : {}),
          ...(event.unfenced ? { unfenced: true } : {}) }];
      this.log(card, "asks", event.title);
      card.setState(ASKING, `${name} asks to ${event.title} — allow or deny it here.`, now);
      host.notice("approval", card);
    } else if (event.type === "resolved") {
      card.runApprovals = card.runApprovals.filter((a) => a.id !== event.id);
      if (card.state === ASKING && !card.runApprovals.length) card.setState(RUNNING, `${name} is working in the background.`, now);
    }
    host.save();
  }

  /** The run is over: its processes have ended (or are reported as left over), and only then is its folder free.
   *  How the worktree ended is read first, while the folder is still held: it is the run's doing. */
  private async finish(card: Card, event: Finished, attempt: number): Promise<void> {
    const { host } = this;
    const changes = await runChangesOf(card, host.git, host.world);
    if (!this.heldBy(card.id, attempt)) return;
    this.runs.delete(card.id);
    const key = [...this.held].find(([, h]) => h.card === card.id && h.attempt === attempt)?.[0];
    if (key !== undefined) {
      const hold = this.held.get(key)!;
      if (event.leftover.length || event.unverified) {
        hold.leftover = true;
        hold.unverified = event.unverified;
      } else {
        this.held.delete(key);
      }
    }
    card.runApprovals = [];
    if (changes) card.runChanges = changes;
    const stopped = this.stopping.delete(card.id);
    const name = card.target ? agentLabel(card.target.agent) : "The run";
    const left = this.cleanupNote(event, card.target ? this.short(workFolder(card)) : "its folder");
    const now = host.clock();
    if (event.ok) {
      card.runAnswer = event.answer;
      card.setState(DELIVERED, left + `${name} finished in the background.`, now);
    } else if (stopped) {
      card.stoppedAt = now;
      card.setState(FAILED, left + (card.stopWhy || "You stopped the background run.")
        + (card.workdir ? "" : " Check the project, then retry it or remove the card."), now);
    } else {
      card.resume = "";                                 // a retry starts fresh
      card.signIn = event.signIn ?? "";
      card.limited = event.limited === true;
      if (card.limited && card.target) host.limited?.(card.target.agent);
      card.setState(FAILED, left + `The background run didn't finish: ${event.error || "unknown error"}`, now);
    }
    host.notice("finished", card);
    host.save();
  }

  private cleanupNote(event: Finished, folder: string): string {
    if (event.unverified) {
      return "Cleanup unverified: terminALL couldn't list the processes it started, so it can't tell whether they all "
        + `ended; ${folder} stays reserved while terminALL runs. `;
    }
    if (event.leftover.length) {
      return `Cleanup incomplete: ${event.leftover.length} process(es) it started (pid ${event.leftover.join(", ")}) still `
        + `run after being forced to stop, so ${folder} stays reserved until they end. `;
    }
    return "";
  }

  private log(card: Card, kind: string, text: string): void {
    card.runLog = [...card.runLog, [this.host.clock(), kind, text] as [number, string, string]].slice(-RUN_LOG);
  }

  /** The user's decision on what a run asked to do. */
  answer(cardId: string, approvalId: string, allow: boolean, reason?: string): { ok: true } | { error: string } {
    const card = this.host.find(cardId);
    const run = this.runs.get(cardId);
    const asked = card?.runApprovals.find((a) => a.id === approvalId);
    if (!card || !run || !asked) return { error: "That request isn't waiting any more." };
    this.log(card, allow ? "allowed" : "denied", asked.title);
    if (!run.answer(approvalId, allow, reason)) return { error: "The run no longer waits for that answer." };
    card.deniedInRow = allow ? 0 : card.deniedInRow + 1;
    if (!allow) card.deniedInRun += 1;
    const patience = reason ? TOLD_WHY : 1;
    const why = card.deniedInRow >= DENIALS_IN_A_ROW * patience ? `${card.deniedInRow} of its requests in a row were denied`
      : card.deniedInRun >= DENIALS_PER_RUN * patience ? `${card.deniedInRun} of its requests were denied` : "";
    if (why) void this.stop(cardId, `terminALL stopped the background run: ${why}.`).catch(() => undefined);
    return { ok: true };
  }

  /** The developer's words for a card's run while it works: they join its turn under way. */
  async steer(cardId: string, text: string): Promise<{ ok: true } | { error: string }> {
    const card = this.host.find(cardId);
    const run = this.runs.get(cardId);
    if (!card || !run || this.stopping.has(cardId)) return { error: "That step isn't running in the background any more." };
    if (!(await run.steer(text))) return { error: "The step can't take words right now. Try again in a moment, or reply once it has answered." };
    this.log(card, "steered", text);
    this.host.save();
    return { ok: true };
  }

  /** Stops a card's run; resolves once its processes have ended (or were forced to) and its end is recorded. Until
   *  then the card says it is stopping, and its folder stays held. */
  async stop(cardId: string, why = ""): Promise<{ ok: true } | { error: string }> {
    const run = this.runs.get(cardId);
    const starting = [...this.held.values()].some((h) => h.card === cardId && h.run === null);
    if (!run && !starting) return { error: "This card has no background run." };
    this.stopping.add(cardId);
    const card = this.host.find(cardId);
    if (card) {
      card.runApprovals = [];
      card.stopWhy = why;
      card.note = "Stopping the background run: waiting for its processes to end…";
    }
    if (run) {
      await run.stop();
      await this.ending.get(cardId);
    }
    return { ok: true };
  }

  /** Ends every run (terminALL is closing: nobody would see their questions), all at once, and waits up to `wait`
   *  seconds for their processes to have ended. */
  async stopAll(wait = STOP_ALL_WAIT): Promise<void> {
    for (const h of this.held.values()) if (h.run === null && h.card) this.stopping.add(h.card);   // still starting: never will
    const runs = [...this.runs];
    for (const [cardId] of runs) this.stopping.add(cardId);
    const all = Promise.all(runs.map(async ([cardId, run]) => {
      await run.stop();
      await this.ending.get(cardId);
    }));
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, wait * 1000)))]);
    clearTimeout(timer);
  }

  cleanupIncomplete(cardId: string): boolean {
    return [...this.held.values()].some((h) => h.card === cardId && h.leftover);
  }

  cleanupUnverified(cardId: string): boolean {
    return [...this.held.values()].some((h) => h.card === cardId && h.unverified);
  }
}

/** A sub-agent of a card's run, started, ended or taking a step: kept on the card, the newest SUB_AGENTS of them. */
export function noteSubAgent(card: Card, event: SubAgent | SubAgentStep): void {
  let sub = card.runSubs.find((s) => s.id === event.id);
  if (!sub) {
    if (event.type === "subagent.step") return;            // a step of one it never saw start
    sub = { id: event.id, task: "", model: "", effort: "", status: "running", steps: [], count: 0 };
    card.runSubs = [...card.runSubs, sub].slice(-SUB_AGENTS);
  }
  if (event.type === "subagent") {
    sub.task = event.task || sub.task;
    sub.model = event.model || sub.model;
    sub.effort = event.effort || sub.effort;
    sub.status = event.status;
  } else {
    sub.steps = [...sub.steps, event.text].slice(-SUB_STEPS);
    sub.count += 1;
  }
}
