// An agent's steps that run side by side: ordinary cards, each in a worktree of its own. Once they have all ended, their
// work is put into the project together, uncommitted, and checked there.
import type { Json } from "../json";
import { DONE as TURN_DONE, joined } from "./chatTurns";
import { agentLabel, ASKING, AWAITING, DELIVERED, FAILED as CARD_FAILED, IN_FLIGHT, type Card } from "./drafts";
import { NEEDS_YOU, OVER, PLANNING, STEP, type Mission } from "./missions";
import type { PieceJoins } from "./pieceJoin";
import { FAILED, JOINED, keptPieces, MAKING, OUTSIDE, READY, underWay, WORKING, type Piece } from "./pieceState";
import type { PieceStart, PieceTrees } from "./pieceTrees";
import type { UsageProvider } from "./planUsage";
import type { PortBlocks } from "./portBlocks";
import { envelope, NOTE, SUPERVISOR, TERMINALL } from "./protocol";
import { scopeOf, type GroupStep } from "./stepGroup";
import { addBrief, addReport, pieceCard, type StepHost } from "./supervisorSteps";

export interface PiecesOptions {
  trees: PieceTrees;
  joins: PieceJoins;
  ports: PortBlocks;
  on: () => boolean;
}

const OUTSIDE_SHOWN = 8;     // files outside a step's own that the supervisor is told

const STOPPED_WITH_AGENT = "You stopped the agent.";

const names = (list: readonly string[]): string =>
  list.slice(0, OUTSIDE_SHOWN).join(", ") + (list.length > OUTSIDE_SHOWN ? ` and ${list.length - OUTSIDE_SHOWN} more` : "");

/** How the note on a round's steps begins once they have all ended. */
const endedText = (m: Mission): string => `Round ${m.round}'s steps ran side by side and have all ended.`;

const untouched = (changes: Json): boolean => changes.state === "complete" && Array.isArray(changes.files) && !changes.files.length
  && !changes.partial && !changes.ambiguous && changes.startHead === changes.endHead;

export class Pieces {
  private readonly jobs = new Set<Promise<unknown>>();              // worktrees being made or removed
  private readonly leftovers = new Map<Piece, Card>();              // ended, but processes of theirs may still run
  private readonly joining = new Map<string, symbol>();             // agents whose steps' work is being put together

  constructor(private readonly host: StepHost, private readonly options: PiecesOptions | null) {}

  on(): boolean {
    return this.options?.on() ?? false;
  }

  /** The commit these steps can start from now, or why they can't run side by side. Changes nothing. */
  async ready(m: Mission, steps: readonly GroupStep[]): Promise<PieceStart> {
    const cannot = (problem: string): PieceStart => ({ base: "", into: "", problem });
    const { chat } = this.host;
    if (!this.options?.on()) return cannot("steps that run side by side are off");
    if (!m.autoNow()) return cannot("steps run side by side only while the agent works on its own");
    if (m.planCut) return cannot("the plan didn't fit, so every step waits for the developer's approval");
    const kind = m.type();
    if (kind.oneBranch && !m.branch) return cannot("the agent's branch isn't made yet: a first step makes it");
    for (const { task } of steps) {
      const slot = kind.sub(task.slot);
      if (slot?.readOnly || slot?.keepsPlan) return cannot(`${slot.id} isn't a sub-agent that changes files`);
      const worker = task.agent || "claude";
      if (!chat.runner.available().includes(worker)) return cannot(`${agentLabel(worker)} can't run in the background here`);
      if (chat.usage.near(worker as UsageProvider, this.host.clock())) return cannot(`${agentLabel(worker)}'s plan window is nearly used up`);
    }
    const root = m.rootOf(steps[0].task.project);
    if (!chat.known().some((p) => p.root === root)) return cannot("the project isn't open any more");
    return this.options.trees.start(root, m.branch);
  }

  begin(m: Mission, steps: readonly GroupStep[], { base, into }: Pick<PieceStart, "base" | "into">): void {
    const round = m.round;
    const pieces = steps.map(({ id, task, writes }): Piece => ({ round, id, slot: task.slot, root: m.rootOf(task.project), writes: [...writes],
      state: MAKING, note: "", outside: [], card: "", path: "", branch: "", base, into, commit: "", ports: 0 }));
    m.pieces = keptPieces([...m.pieces, ...pieces]);
    m.card = "";
    this.host.set(m, STEP, `Round ${round}: making a worktree for each of its ${steps.length} steps…`);
    this.job(this.make(m, steps, pieces));
  }

  private job(work: Promise<unknown>): void {
    const p = work.catch(() => undefined).finally(() => this.jobs.delete(p));
    this.jobs.add(p);
  }

  async settled(): Promise<void> {
    while (this.jobs.size) await Promise.all([...this.jobs]);
  }

  private async make(m: Mission, steps: readonly GroupStep[], pieces: readonly Piece[]): Promise<void> {
    const { trees, ports } = this.options!;
    let why = "";
    for (const p of pieces) {
      if (why || !this.waits(m, p)) break;
      try {
        const tree = await trees.make(p.root, p.base, `${m.id.replace(/[^A-Za-z0-9_-]/g, "-")}-r${p.round}-${p.id}`);
        Object.assign(p, { path: tree.path, branch: tree.branch });
        p.ports = await ports.take();
      } catch (e) {
        why = `git couldn't make the worktree of step ${p.id}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (why) {                                             // all of them or none: half a round helps nobody
      for (const p of pieces) if (this.waits(m, p)) Object.assign(p, { state: FAILED, note: why });
    }
    if (why || !pieces.every((p) => this.waits(m, p))) {
      await Promise.all(pieces.map((p) => this.close(p)));
      if (why && this.keeps(m)) this.finish(m, pieces);
    } else {
      for (const [i, p] of pieces.entries()) {
        const card = pieceCard(this.host, m, steps[i].task, p);
        p.card = card.id;
        p.state = WORKING;
        addBrief(this.host, m, card, steps[i].task, { step: p.id, writes: p.writes });
      }
    }
    this.host.chat.save();
  }

  private keeps(m: Mission): boolean {
    return this.host.chat.missions.includes(m) && !OVER.includes(m.state);
  }

  private waits(m: Mission, p: Piece): boolean {
    return this.keeps(m) && p.state === MAKING;
  }

  /** Tries again to clean up after steps whose processes outlived them. */
  tidy(): void {
    for (const [p, card] of [...this.leftovers]) {
      this.leftovers.delete(p);
      this.job(this.close(p, card));
    }
  }

  /** Brings the round's steps in line with their runs; the cards to send now. */
  follow(m: Mission, pausedChat: boolean): Card[] {
    const { chat } = this.host;
    const send: Card[] = [];
    const round = underWay(m);
    let asking = 0;
    for (const p of round) {
      if (p.state === MAKING) continue;
      const card = chat.find(p.card);
      if (!card) {
        this.failed(m, p, undefined, "Its card was removed.");
      } else if (card.state === AWAITING && !card.sentText) {
        if (!m.autoFor(card.slot)) {
          this.failed(m, p, card, "Auto mode was turned off before it started.");
          continue;
        }
        if (pausedChat || !chat.approveCard(card)) continue;
        this.options?.ports.hold(p.ports);
        send.push(card);
      } else if (IN_FLIGHT.includes(card.state)) {
        if (card.state === ASKING) asking += 1;
      } else if (card.state === DELIVERED) {
        this.answered(m, p, card);
      } else {
        this.failed(m, p, card, card.state === AWAITING ? "terminALL stopped while it ran." : card.note);
      }
    }
    const left = underWay(m);
    if (left.length) {
      const what = left.some((p) => p.state === MAKING) ? "getting ready" : `${left.length} of ${this.ofRound(m).length} steps still at work`;
      this.host.set(m, STEP, `Round ${m.round}: ${what}${asking ? `, ${asking} waiting for your answer` : ""}.`);
    } else {
      this.finish(m, this.ofRound(m));
    }
    return send;
  }

  private ofRound(m: Mission): Piece[] {
    return m.pieces.filter((p) => p.round === m.round);
  }

  private answered(m: Mission, p: Piece, card: Card): void {
    const { outcome, texts } = this.host.chat.turns.turn(card);
    if (outcome !== TURN_DONE) return this.failed(m, p, card, "It ended without an answer.");
    const scope = scopeOf(card.runChanges, p.writes);
    p.outside = scope.outside;
    p.state = scope.outside.length || scope.unknown ? OUTSIDE : READY;
    p.note = scope.unknown || (scope.outside.length ? `It changed files it didn't name: ${names(scope.outside)}.` : "");
    addReport(this.host, m, card, joined(texts), { step: p.id, writes: p.writes, ...(scope.outside.length ? { outside: scope.outside } : {}),
      ...(scope.unknown ? { unchecked: scope.unknown } : {}) });
    this.job(this.close(p, card));
  }

  private failed(m: Mission, p: Piece, card: Card | undefined, why: string): void {
    p.state = FAILED;
    p.note = why;
    if (card && /requests .*were denied/.test(card.stopWhy)) this.host.escalate?.(m, "its requests were denied too often");
    this.job(this.close(p, card));
  }

  /** Gives back its ports, and its worktree when nothing was changed in it. */
  private async close(p: Piece, card?: Card): Promise<void> {
    const { runs } = this.host.chat;
    if (card && (runs.cleanupIncomplete(card.id) || runs.cleanupUnverified(card.id))) {
      this.leftovers.set(p, card);
      return;
    }
    this.options?.ports.release(p.ports);
    p.ports = 0;
    const started = card && Object.keys(card.runStart).length > 0;
    if (!p.path || !this.options) return;
    if (p.state === JOINED) {
      if (await this.options.joins.drop(p.root, { path: p.path, branch: p.branch, base: p.base }, p.commit)) p.path = "";
      this.host.chat.save();
      return;
    }
    if (started && !untouched(card.runChanges)) return;
    if (await this.options.trees.dropUnchanged(p.root, { path: p.path, branch: p.branch, base: p.base })) {
      p.path = p.branch = "";
      this.host.chat.save();
    }
  }

  /** Every step of the round has ended: their work is put together, then the supervisor is told. */
  private finish(m: Mission, pieces: readonly Piece[]): void {
    if (this.joining.has(m.id)) return;
    if (!pieces.some((p) => p.state === JOINED || (p.state === READY && p.path))) return this.tell(m, pieces, "");
    const free = this.host.chat.runs.reserve(pieces[0].root, "putting an agent's steps together");
    if (!free) return this.host.set(m, STEP, `Round ${m.round}: its steps are done, waiting for another run in the project's folder to end.`);
    const own = Symbol();
    this.joining.set(m.id, own);
    this.host.set(m, STEP, `Round ${m.round}: putting its steps' work together…`);
    const current = () => this.keeps(m) && this.joining.get(m.id) === own;
    const earlier = [...this.jobs];
    const joined = Promise.all(earlier).then(() => this.join(m, pieces, current))
      .catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    this.job(joined);                                      // the check isn't one: stopping the agent doesn't wait for it
    void joined.then(async (problem) => {
      if (!current()) return;
      if (problem) {
        this.host.set(m, NEEDS_YOU, `Round ${m.round}'s steps are done, but their work isn't in the project yet: ${problem}. `
          + "Sort that out and reply to try again, or stop the agent.");
        return;
      }
      const checked = await this.check(m, pieces);
      if (current()) this.tell(m, pieces, checked);
    }).catch((e: unknown) => {
      if (current()) this.host.set(m, NEEDS_YOU, `Putting round ${m.round}'s steps together failed: ${e instanceof Error ? e.message : String(e)}. Reply to try again.`);
    }).finally(() => {
      free();
      if (this.joining.get(m.id) === own) this.joining.delete(m.id);
      this.host.chat.save();
    });
  }

  /** Puts the round's usable work into the project; why it couldn't ("" when it did). */
  private async join(m: Mission, pieces: readonly Piece[], current: () => boolean): Promise<string> {
    const { joins } = this.options!;
    const usable = pieces.filter((p) => p.state === READY && p.path);
    for (const p of usable) {
      if (!current()) return "";
      const kept = await joins.keep({ path: p.path, branch: p.branch, base: p.base }, p.writes)
        .catch((e: unknown) => ({ commit: "", outside: [], problem: e instanceof Error ? e.message : String(e) }));
      if ("problem" in kept) {
        Object.assign(p, { state: FAILED, note: `Its work couldn't be read: ${kept.problem}.` });
        continue;
      }
      const { outside } = kept;
      p.commit = kept.commit;
      // read again now: something it left running may have written since it ended
      if (outside.length) Object.assign(p, { state: OUTSIDE, outside, note: `It changed files it didn't name: ${names(outside)}.` });
      else if (!p.commit) this.job(this.close(p));          // it put everything back as it was
    }
    const work = usable.filter((p) => p.state === READY && p.commit);
    if (!work.length || !current()) return "";
    const { root, into, base } = work[0];
    const put = await joins.put(root, into, base, work);
    if (put.problem && !put.lasting) return put.problem;
    for (const p of work) {
      const files = put.conflicts[p.id];
      if (put.lasting) Object.assign(p, { state: FAILED, note: `Its work couldn't be put into the project: ${put.problem}.` });
      else if (files) Object.assign(p, { state: FAILED, note: `Its work conflicts with newer commits in the project, in ${names(files)}.` });
      else p.state = JOINED;
      if (p.state === JOINED) this.job(this.close(p, this.host.chat.find(p.card)));
    }
    if (!current() && work.some((p) => p.state === JOINED)) m.note += " Its last steps' work is in the project, uncommitted.";
    this.host.chat.save();
    return "";
  }

  /** What the project's check says of the work now in it, in words for the supervisor. */
  private async check(m: Mission, pieces: readonly Piece[]): Promise<string> {
    if (!pieces.some((p) => p.state === JOINED)) return "";
    if (pieces.some((p) => p.state === OUTSIDE || p.state === FAILED)) return " terminALL didn't run the project's check, as a step's work is missing.";
    this.host.set(m, STEP, `Round ${m.round}: checking its steps' work together…`);
    const result = await this.host.check?.(m, pieces[0].root);
    if (!result?.ran.length) return " No check command is set for the project, so nothing has checked the work together.";
    if (!result.failed.length) return ` terminALL ran the project's check on all of it together, and it passed: ${result.ran.join(", ")}.`;
    this.host.escalate?.(m, "the check of its steps' work together failed");
    return ` terminALL ran the project's check on all of it together, and it failed.\n\n${result.failed.join("\n\n")}\n\n`;
  }

  /** Tells the supervisor how each step of the round stands. */
  private tell(m: Mission, pieces: readonly Piece[], checked: string): void {
    const { chat } = this.host;
    const cards = pieces.flatMap((p) => chat.find(p.card) ?? []);
    const told = pieces.map((p) => {
      if (p.state === JOINED) return `${p.id}: its work is in the project.`;
      if (p.state === READY) return `${p.id}: it changed no files.`;
      const card = chat.find(p.card);
      const kept = p.path && !(card && untouched(card.runChanges)) ? ` What it did is only in a worktree of its own, on ${p.branch}.` : "";
      return p.state === OUTSIDE ? `${p.id}: ${p.note} Its work was left out.${kept}` : `${p.id}: it didn't go through. ${p.note}${kept}`;
    });
    const next = pieces.some((p) => p.state === JOINED)
      ? ` The work is in the project's folder on ${pieces[0].into}, uncommitted: the next steps build on it one at a time, and one of them `
        + "commits it all together, by the project's rules." : " Nothing of this round is in the project.";
    m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round, { text: `${endedText(m)} `
      + `${told.join(" ")}${checked}${next}` }, this.host.clock()));
    const signIn = cards.find((c) => c.state === CARD_FAILED && c.signIn)?.signIn ?? "";
    const stopped = pieces.filter((p) => p.note !== STOPPED_WITH_AGENT && chat.find(p.card)?.stoppedAt);
    if (signIn || stopped.length) {
      const which = pieces.find((p) => p.state === FAILED && chat.find(p.card)?.signIn) ?? stopped[0];
      this.host.set(m, NEEDS_YOU, `Round ${m.round}'s step ${which.id} didn't go through. ${which.note} Reply with what to do next.`, signIn);
    } else {
      this.host.set(m, PLANNING, `Reading round ${m.round}'s reports…`);
    }
  }

  /** The supervisor hasn't been told how the round ended (its work couldn't be joined, or the agent was stopped): a reply
   *  finishes that before it plans on. */
  unfinished(m: Mission): boolean {
    return this.options !== null && !m.card && this.ofRound(m).length > 0
      && !m.messages.some((x) => x.type === NOTE && x.round === m.round && String(x.body.text).startsWith(endedText(m)));
  }

  /** Deletes the branches of joined work that is committed in the project now (the agent has ended). */
  forget(m: Mission): void {
    for (const p of m.pieces.filter((x) => x.state === JOINED && x.commit && !x.path)) {
      this.job((async () => {
        if (await this.options?.joins.forget(p.root, p.branch, p.commit)) p.commit = p.branch = "";
        this.host.chat.save();
      })());
    }
  }

  /** Stops the round's steps (the agent was stopped); resolves once their runs have ended. */
  async stop(m: Mission): Promise<void> {
    const { chat } = this.host;
    this.joining.delete(m.id);
    const pieces = underWay(m);
    for (const p of pieces) Object.assign(p, { state: FAILED, note: STOPPED_WITH_AGENT });
    await this.settled();                                  // a worktree still being made is there, or isn't, from here on
    await Promise.all(pieces.map(async (p) => {
      const card = chat.find(p.card);
      if (card && IN_FLIGHT.includes(card.state)) {
        if ("error" in await chat.stopRun(card.id)) card.approved = "";     // not started yet: now it never will
      }
      else if (card && !card.sentText) chat.cards = chat.cards.filter((c) => c !== card);
      await this.close(p, card);
    }));
  }
}
