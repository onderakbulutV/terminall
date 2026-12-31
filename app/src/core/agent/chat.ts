// The agents' engine: the task cards that are agents' steps, which the user can edit, retarget and approve, and which
// are sent one by one. It can still draft cards from a request and run chains (its tests use them). No UI code: the
// window calls these methods and draws view(). Editing has no side effects on terminals; only send() types (through
// the Dispatcher), or starts a background run.
//
// Python held one lock around each of these steps; here each step runs without an await in the middle, and where
// Python let go of the lock (a provider call, a run starting or stopping, a card being typed) the state is checked
// again after the await, as Python did.
import type { Fence } from "@shared/agentHost";
import { PlanUsage } from "./planUsage";
import { isSignInProvider, signInNeeded } from "@shared/agentAccounts";
import type { ModelProvider } from "@shared/agentModels";
import type { Json } from "../json";
import { isObject } from "../json";
import { chainRevision, CardIds, check, DELIVERED, edit, IN_FLIGHT, isBackground, NEEDS_INPUT, one, unapprove,
  CHAIN_AUTO, CHAIN_STEPS, AWAITING, type Card, type Project } from "./drafts";
import { BackgroundRuns } from "./chatRuns";
import { advance, chainsOf, complete, executing, reconcile, type Paused } from "./chatChains";
import { buildProviderCards, buildTemplateCards } from "./chatDraftCards";
import { TurnReader } from "./chatTurns";
import { realGit, type ChatWorld, type RunGit } from "./chatWorld";
import { chatView, chatSummary } from "./chatView";
import { thousands } from "./clockText";
import { Dispatcher, type Outcome, type SessionWriter } from "./dispatch";
import { Inbox } from "./inbox";
import { missionCodec, MissionIds, type Mission } from "./missions";
import { ProviderError, validate, type Provider } from "./plan";
import { place, projects, refreshChoices, route } from "./routing";
import { Runner } from "./runs";
import { cpLen } from "./text";
import { MAX_REQUEST, tidyRequest } from "./chatRequest";

const DRAFTED_KEPT = 8;        // how the latest few requests ended, by the window's id

export interface ChatOptions {
  world: ChatWorld;
  writer: SessionWriter;
  /** Who drafts: asked again for every request, so a changed setting or key applies at once. */
  provider: () => Promise<Provider>;
  clock: () => number;
  sleep: (seconds: number) => Promise<void>;
  confirmWait?: number;
  /** The text added to every new card's prompt (Settings › Supervisor). */
  rules?: () => string;
  /** Where the cards are kept across restarts (null: only until the window closes). */
  inboxPath?: string | null;
  /** Starts background runs (none by default: the app passes the real agents, tests and the demo fakes). */
  runner?: Runner;
  git?: RunGit;
  home?: string;
  /** Seconds a step's session must stay idle before its answer is taken (chatTurns.ts SETTLED). */
  settled?: number;
}

/** How drafting a request ended. `signIn`: it failed because the drafting agent's sign-in is needed. */
export type DraftResult = { cards: number; questions: string[] } | { error: string; signIn?: ModelProvider };

export type Result<T extends Json = Record<never, never>> = ({ ok: true } & T) | { error: string };
export interface Approved {
  ok: boolean;
  why: string;
  card: Card | null;
}

export class AgentChat {
  /** The fence around a step's run (supervisor.ts); null for a step you answer yourself. */
  fenceFor: (card: Card, root: string) => Fence | null = () => null;
  readonly world: ChatWorld;
  readonly clock: () => number;
  readonly dispatcher: Dispatcher;
  readonly ids = new CardIds();
  readonly missionIds = new MissionIds();
  readonly inbox: Inbox<Mission>;
  readonly runner: Runner;
  readonly runs: BackgroundRuns;
  /** What the background runs said about the plans' usage windows, for every agent. */
  readonly usage = new PlanUsage();
  readonly turns: TurnReader;
  readonly home: string;
  cards: Card[];
  requests: Json[];                                // {ts, text, questions, error}
  missions: Mission[];                             // the agents (missions.ts), run by supervisor.ts
  drafting = false;
  drafted = new Map<string, { ok: boolean; error: string }>();   // request id -> how its drafting ended
  readonly lastTurn = new Map<string, string>();   // a chain step's card id -> how its turn stood when last looked at
  notices: ["approval" | "finished", Card][] = [];  // for the window to tell

  constructor(private readonly options: ChatOptions) {
    this.world = options.world;
    this.clock = options.clock;
    this.home = options.home ?? "";
    this.runner = options.runner ?? new Runner(new Map(), () => false);
    this.inbox = new Inbox({ path: options.inboxPath ?? null, ids: this.ids, clock: this.clock,
      missions: missionCodec(this.missionIds) });
    const loaded = this.inbox.load(this.clock());
    this.cards = loaded.cards;
    this.requests = loaded.requests;
    this.missions = loaded.missions;
    this.dispatcher = new Dispatcher({ store: this.world, writer: options.writer, clock: this.clock, sleep: options.sleep,
      confirmWait: options.confirmWait, onChange: () => this.save() });
    this.turns = new TurnReader(this.world, this.clock, options.settled);
    const chat = this;
    this.runs = new BackgroundRuns({
      world: this.world, runner: this.runner, git: options.git ?? realGit, home: this.home, clock: this.clock,
      find: (id) => chat.find(id), save: () => chat.save(), notice: (kind, card) => chat.notices.push([kind, card]),
      usage: (report) => chat.usage.record(report, chat.clock()),
      limited: (agent) => chat.usage.usedUp(agent, chat.clock()),
      fence: (card, root) => chat.fenceFor(card, root),
    });
  }

  /** The projects and the sessions that can take a card, background runs included. */
  known(): Project[] {
    return projects(this.world, this.runner.available());
  }

  rules(): string {
    return one(this.options.rules?.() ?? "");
  }

  save(): void {
    this.inbox.save(this.cards, this.requests, this.missions);
  }

  // ---- drafting (no side effects on terminals)
  /** Asks the provider for tasks and adds a card per task. rid: the window's id for this request; how it ended is
   *  kept under it in `drafted`, set before `drafting` turns off, whatever ended it. */
  async draft(text: string, rid = ""): Promise<DraftResult> {
    const request = tidyRequest(text);
    if (!request) return this.recordDraftResult(rid, { error: "Write a request first." });
    if (cpLen(request) > MAX_REQUEST) {
      return this.recordDraftResult(rid, { error: `The request is ${thousands(cpLen(request))} characters; the limit is `
        + `${thousands(MAX_REQUEST)}. Shorten it, or split it into two requests.` });
    }
    if (this.drafting) return this.recordDraftResult(rid, { error: "Still drafting the previous request." });
    this.drafting = true;
    const entry: Json = { ts: this.clock(), text: request, questions: [], error: "" };
    this.requests.push(entry);
    let result: DraftResult = { error: "Drafting stopped unexpectedly." };
    try {
      result = await this.draftCards(request, entry);
      return result;
    } catch (e) {                                   // only its type is kept: requests are saved
      entry.error = `Drafting failed unexpectedly (${e instanceof Error ? e.name : typeof e}). Your request is still in `
        + "the field: try again, or check the drafting settings in Settings › Supervisor.";
      result = { error: entry.error as string };
      return result;
    } finally {
      this.recordDraftResult(rid, result);
      this.drafting = false;
      this.save();
    }
  }

  private async draftCards(request: string, entry: Json): Promise<DraftResult> {
    const known = this.known();
    const names = [...new Set(known.map((p) => p.name))].sort();
    let plan;
    try {
      plan = validate(await (await this.options.provider()).plan(request, names), names);
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      entry.error = e.message;
      if (e.signIn) entry.sign_in = e.signIn;
      return { error: e.message, ...(e.signIn ? { signIn: e.signIn } : {}) };
    }
    const now = this.clock();
    const rules = this.rules();
    const cards = buildProviderCards(plan.tasks, known, { ids: this.ids, rules, now });
    this.cards = [...cards, ...this.cards];
    entry.questions = plan.questions;
    return { cards: cards.length, questions: plan.questions };
  }

  /** Keeps how the request `rid` ended, for the window to match with the request it sent. */
  private recordDraftResult<T extends object>(rid: string, result: T): T {
    if (rid) {
      const error = "error" in result && typeof result.error === "string" ? result.error : "";
      const signIn = "signIn" in result && isSignInProvider(result.signIn) ? result.signIn : null;
      this.drafted.set(rid, { ok: !error, error, ...(error && signIn ? { signIn: signInNeeded(signIn) } : {}) });
      for (const old of [...this.drafted.keys()].slice(0, -DRAFTED_KEPT)) this.drafted.delete(old);
    }
    return result;
  }

  // ---- review
  find(cardId: string): Card | undefined {
    return this.cards.find((c) => c.id === cardId);
  }

  edit(cardId: string, fields: unknown): Result<{ rejected: string[] }> {
    const card = this.find(cardId);
    if (!card) return { error: "No such card." };
    if (card.workdir) return { error: BESIDE_OTHERS };
    if (IN_FLIGHT.includes(card.state) || card.state === DELIVERED) {
      return { error: "This card was already sent — draft a new one to change it." };
    }
    const rejected = edit(card, isObject(fields) ? fields : {}, this.clock());
    this.unapproveChain(card);
    this.save();
    return { ok: true, rejected };
  }

  /** Picks the card's project by its folder (two repositories can share a name). */
  chooseProject(cardId: string, root: string): Result {
    const card = this.find(cardId);
    const project = this.known().find((p) => p.root === root);
    if (card?.workdir) return { error: BESIDE_OTHERS };
    if (!card || !project || settled(card)) return { error: "Can't change this card's project." };
    place(card, project, this.clock());
    this.unapproveChain(card);
    this.save();
    return { ok: true };
  }

  /** The user's choice of session, checked against the sessions open right now. It replaces the automatic one and
   *  takes back any approval of the card (and of its chain). A card that was typed into a session stays with it. */
  chooseTarget(cardId: string, sid: string): Result {
    const card = this.find(cardId);
    if (card?.workdir) return { error: BESIDE_OTHERS };
    if (!card || settled(card)) return { error: "Can't change this card's session." };
    if (card.sentText) {
      const name = card.target ? card.target.name : "its session";
      return { error: `This card was typed into ${name} before, so it stays with that session — retry it there, or remove `
        + "it and draft a new card." };
    }
    const now = this.clock();
    refreshChoices(card, this.known(), now);
    const target = card.choices.find((t) => t.sid === sid);
    if (!target) {
      return { error: "That session can't take this card any more (it closed, or works in another project) — the list "
        + "shows the sessions that can." };
    }
    card.target = target;
    card.targetLost = "";
    card.resume = "";                                 // another worker: it starts fresh
    card.approved = "";
    card.state = NEEDS_INPUT;
    check(card, now);
    this.unapproveChain(card);
    this.save();
    return { ok: true };
  }

  /** Removes a card, and the later steps that need its answer (they could never be sent). */
  remove(cardId: string): Result<{ removed: number }> {
    const card = this.find(cardId);
    if (!card || IN_FLIGHT.includes(card.state)) return { error: "A card on its way can't be removed." };
    if (card.owner) {
      return { error: "This card is a step of an agent: reply to the agent to have it written again, or stop the agent." };
    }
    const gone = new Set([card.id]);
    for (const c of this.cards) {                   // cards of a chain are kept in step order
      if (gone.has(c.after) && !IN_FLIGHT.includes(c.state)) gone.add(c.id);
    }
    this.cards = this.cards.filter((c) => !gone.has(c.id));
    this.save();
    return { ok: true, removed: gone.size };
  }

  /** Removes a whole chain from the list: every step, sent or not (what was sent stays in its session). Refused while
   *  a step is on its way, since what becomes of it is still to be seen. */
  removeChain(chain: string): Result<{ removed: number }> {
    const cards = this.chainCards(chain);
    if (!cards.length) return { error: "That chain isn't listed any more." };
    const busy = cards.find((c) => IN_FLIGHT.includes(c.state) || this.runs.runs.has(c.id));
    if (busy) {
      return { error: `Step ${busy.step} of this chain is on its way — remove the chain once it has arrived, or stop its `
        + "run first." };
    }
    const gone = new Set(cards.map((c) => c.id));
    this.cards = this.cards.filter((c) => !gone.has(c.id));
    for (const id of gone) {
      this.lastTurn.delete(id);
      this.turns.forget(id);
    }
    this.save();
    return { ok: true, removed: gone.size };
  }

  /** Fresh cards from a chain template's steps ([{agent, text, after}], filled in) for the project at `root`:
   *  unapproved, routed like drafted ones. No provider is asked. */
  launchChain(steps: unknown, root: string, source: string): { cards: number } | { error: string } {
    const project = this.known().find((p) => p.root === root);
    if (!project) return { error: "That project isn't open any more — choose another." };
    const now = this.clock();
    const rules = this.rules();
    const cards = buildTemplateCards(steps, project, source, { ids: this.ids, rules, now });
    this.cards = [...cards, ...this.cards];
    this.save();
    return { cards: cards.length };
  }

  // ---- chains: one session's answer feeds the next step (chatChains.ts)
  chainCards(chain: string): Card[] {
    return this.cards.filter((c) => chain && c.chain === chain).sort((a, b) => a.step - b.step);
  }

  revision(chain: string): string {
    return chainRevision(this.chainCards(chain));
  }

  /** Approves for sending, against the chain's current revision. */
  approveCard(card: Card, opts: { retry?: boolean; shown?: [string, string] } = {}): boolean {
    return this.approveWithChainRevision(card, opts).ok;
  }

  /** The dispatcher's approval of the card, against its chain's current revision ("" for a card on its own). */
  private approveWithChainRevision(card: Card, opts: { retry?: boolean; shown?: [string, string] }): Outcome {
    return this.dispatcher.approve(card, { ...opts, chainRev: card.chain ? this.revision(card.chain) : "" });
  }

  /** A change to what the chain's approval covers (a step's text, its session) takes it back from the steps not sent
   *  yet: they need the chain approved again. */
  private unapproveChain(card: Card): void {
    if (!card.chain) return;
    const rev = this.revision(card.chain);
    for (const c of this.chainCards(card.chain)) {
      if (!settled(c) && c.chainRev !== rev) {
        c.chainMode = "";
        c.chainRev = "";
        if (c.approved) unapprove(c, this.clock());
      }
    }
  }

  /** Approves a chain's steps and the sessions they go to. CHAIN_STEPS: each step's prompt still needs its own
   *  approval. CHAIN_AUTO: every step is approved now; the first is sent at once and each later one as soon as the
   *  earlier step has answered. revision: as the page showed it (null: whatever it is now). Returns the cards to
   *  send now. */
  approveChain(chain: string, mode: string, revision: string | null): { ok: boolean; why: string; send: Card[] } {
    if (mode !== CHAIN_STEPS && mode !== CHAIN_AUTO) return { ok: false, why: "Unknown approval.", send: [] };
    const cards = this.chainCards(chain);
    if (!cards.length) return { ok: false, why: "No such chain.", send: [] };
    const busy = this.paused();
    if (busy) return { ok: false, why: busy.reason, send: [] };
    const pending = cards.filter((c) => !settled(c));
    if (pending.some((c) => !c.target || (c.targetLost && !c.sentText))) {
      return { ok: false, why: "Choose a session for every step first.", send: [] };
    }
    const rev = this.revision(chain);
    if (revision !== null && revision !== rev) {
      return { ok: false, why: "The chain changed since it was shown — check it, then approve again.", send: [] };
    }
    for (const c of pending) {
      c.chainMode = mode;
      c.chainRev = rev;
    }
    const send = mode === CHAIN_AUTO
      ? pending.filter((c) => c.state === AWAITING && !c.sentText && this.approveCard(c)) : [];
    this.save();
    return { ok: true, why: "", send };
  }

  reconcile(): Card[] {
    return reconcile(this);
  }

  advance(): [Card, boolean][] {
    return advance(this);
  }

  complete(): Card[] {
    return complete(this);
  }

  chains(): Map<string, Card[]> {
    return chainsOf(this.cards);
  }

  /** Why approvals are paused right now (a chain is under way), or null. */
  paused(): Paused | null {
    return executing(this);
  }

  // ---- approval and dispatch
  /** Marks one card for sending. shown: (prompt, session id) as the page showed them; a card that changed since isn't
   *  approved. The caller sends it next. */
  approve(cardId: string, retry = false, shown?: [string, string]): Approved {
    const card = this.find(cardId);
    if (!card) return { ok: false, why: "No such card.", card: null };
    // its agent sends it, once: nothing would read another run
    if (card.workdir) return { ok: false, why: "This step ran beside others. Reply to its agent to have it done again.", card: null };
    const busy = this.paused();
    if (busy) return { ok: false, why: busy.reason, card: null };
    const out = this.approveWithChainRevision(card, { retry, shown });
    if (out.ok) this.save();
    return { ok: out.ok, why: out.why, card: out.ok ? card : null };
  }

  /** The cards awaiting approval, marked for sending ("approve all ready"). shown: card id -> (prompt, session id) as
   *  the page showed them; only those cards, and only unchanged ones. */
  approveReady(shown?: Map<string, [string, string]>): Card[] {
    const out: Card[] = [];
    for (const card of this.cards) {
      if (card.state !== AWAITING || card.sentText || card.workdir) continue;
      if (shown && !shown.has(card.id)) continue;
      if (this.paused()) break;                     // a chain step approved just now: the rest wait for it
      if (this.approveCard(card, { shown: shown?.get(card.id) })) out.push(card);
    }
    if (out.length) this.save();
    return out;
  }

  /** Sends an approved card: typed into its session, or given to a new background run. Resolves to its state. */
  send(card: Card): Promise<string> {
    return isBackground(card.target) ? this.runs.start(card) : this.dispatcher.dispatch(card);
  }

  answerRun(cardId: string, approvalId: string, allow: boolean, why?: string): Result {
    return this.runs.answer(cardId, approvalId, allow, why);
  }

  stopRun(cardId: string): Promise<Result> {
    return this.runs.stop(cardId);
  }

  stopAll(wait?: number): Promise<void> {
    return this.runs.stopAll(wait);
  }

  /** The agents' own session ids of background runs (the window tells about those itself). */
  runSessions(): Set<string> {
    return new Set(this.cards.filter((c) => c.runSession).map((c) => c.runSession));
  }

  takeNotices(): ["approval" | "finished", Card][] {
    const out = this.notices;
    this.notices = [];
    return out;
  }

  /** A card is being typed into this session (a hand-typed send must wait). */
  busyWith(sid: string): boolean {
    return Boolean(sid) && (this.dispatcher.busyWith(sid)
      || this.cards.some((c) => c.target?.sid === sid && IN_FLIGHT.includes(c.state)));
  }

  // ---- what the page shows (chatView.ts)
  summary(): ReturnType<typeof chatSummary> {
    return chatSummary(this);
  }

  /** The cards, chains and requests. Cards not on their way are routed again (restored after a restart) and their
   *  sessions checked against the open ones first. */
  view(): ReturnType<typeof chatView> {
    this.runs.releaseEnded();
    const known = this.known();
    const now = this.clock();
    for (const card of this.cards) {
      if (settled(card)) continue;
      if (!card.root && !card.projects.length) route(card, known, now);
      refreshChoices(card, known, now);
    }
    return chatView(this);
  }
}

/** On its way, or delivered: no longer changed by the user. */
const BESIDE_OTHERS = "This step runs beside others in a worktree of its own, so it can't be changed. Reply to its agent instead.";

export const settled = (card: Card): boolean => IN_FLIGHT.includes(card.state) || card.state === DELIVERED;
