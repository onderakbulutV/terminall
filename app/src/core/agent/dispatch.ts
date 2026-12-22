// Sends an approved card to its session, with the same safeguards as a message typed by hand, and reports where
// it got to. No UI code.
//
// One card at a time. Right before the text is typed, and again before the Enter that submits it, the session
// must still be the approved one (pid, terminal, provider, repository), and must be neither working nor asking
// something; its terminal must be ready for text (SessionWriter.problem). A card is "delivered" only once the
// session's own record shows a prompt equal to the card's text; anything less is "delivery uncertain", for the
// user to review before trying again.
//
// What terminALL's Python app did by reading Terminal.app's screen (finding the input line, spotting a menu,
// clearing a draft so the card goes alone, waiting for a long paste to be drawn, pressing Enter again when the
// agent took it as part of the paste) is the SessionWriter's job here: the app writes to its own terminals.
import type { Turn } from "../claude/transcript";
import {
  APPROVABLE, BLOCKED, DELIVERED, FAILED, findPrompt, IN_FLIGHT, SENDING, STAGED, SUBMITTED, UNCERTAIN,
  type Card, type Target,
} from "./drafts";
import type { SessionLike } from "./routing";
import { squeeze } from "./text";

export const CONFIRM_WAIT = 20;     // seconds to wait for the session to record the prompt
export const CONFIRM_STEP = 1;

/** The result of a step that can fail; `why` says what went wrong in plain words. */
export interface Outcome {
  ok: boolean;
  why: string;
}

/** Types into a session's terminal. The app implements it by writing to the terminal it owns (its PTY). */
export interface SessionWriter {
  /** Why the session's terminal can't take text right now ("" when it can): its agent isn't in the foreground,
   *  a menu is open, its input line can't be found. */
  problem(target: Target): Promise<string>;
  /** Puts the text on the agent's input line, alone (a draft already there is replaced), without submitting it;
   *  resolves once the text is shown there. `cleared`: other text was in the box and was removed. `written`: the
   *  text reached the terminal, even when it then didn't show on the input line (so it may be there). */
  type(target: Target, text: string): Promise<Outcome & { cleared: boolean; written: boolean }>;
  /** Submits what is on the input line (Enter), pressing it again if the agent took it as part of the text. */
  submit(target: Target): Promise<Outcome>;
}

/** The sessions as the dispatcher sees them. */
export interface DispatchStore {
  find(sid: string): SessionLike | undefined;
  gitRoot(folder: string): string | null;
  /** Reads the sessions and their records again, so a prompt just sent can be seen. */
  refresh(): Promise<void>;
  /** Notes a step in the live feed ("dash": typed, "enter": submitted). */
  addFlow(ts: number, sid: string, name: string, kind: "dash" | "enter", text: string): void;
}

export interface DispatcherOptions {
  store: DispatchStore;
  writer: SessionWriter;
  clock: () => number;
  sleep: (seconds: number) => Promise<void>;
  confirmWait?: number;
  /** Saves the inbox; called before anything reaches the terminal, and after every change of state. */
  onChange?: (card: Card) => void;
}

const errorName = (e: unknown): string => (e instanceof Error ? e.name : typeof e);

export class Dispatcher {
  /** The session being sent to right now. */
  active: string | null = null;
  onChange: (card: Card) => void;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: DispatcherOptions) {
    this.onChange = options.onChange ?? (() => {});
  }

  // ---- approval
  /** Binds the card's exact prompt to its exact session and marks it for sending; call dispatch() next. A second
   *  click on a card on its way does nothing. shown: the prompt and session id the user approved on the page; the
   *  approval is refused when either has changed since. A card that was typed before needs retry, whatever happened
   *  to it since. chainRev: the chain's current revision; a step whose chain was approved for another is refused. */
  approve(card: Card, opts: { retry?: boolean; shown?: [prompt: string, sid: string]; chainRev?: string } = {}): Outcome {
    const why = this.refusal(card, opts.retry ?? false, opts.shown, opts.chainRev ?? "");
    if (why) return { ok: false, why };
    card.approved = card.binding();
    card.setState(SENDING, "Checking the session…", this.options.clock());
    return { ok: true, why: "" };
  }

  private refusal(card: Card, retry: boolean, shown: [string, string] | undefined, chainRev: string): string {
    const inFlight = IN_FLIGHT.includes(card.state);
    if (shown && (shown[0] !== card.prompt() || !card.target || shown[1] !== card.target.sid)) {
      return "The card changed since it was shown — check it, then approve again.";
    }
    if (card.sentText && !retry && !inFlight && card.state !== DELIVERED) {
      return "This card was typed into its session before: check the session, then choose Retry.";
    }
    if (inFlight) return "This card is already on its way.";
    if (card.state === DELIVERED) return "This card was delivered.";
    if (card.state === UNCERTAIN && !retry) return "It may already have arrived: check the session, then choose Retry.";
    if (card.chain && (!card.chainMode || card.chainRev !== chainRev)) return "Approve the chain first: its steps and the sessions they go to.";
    if (card.after && !card.input) return "This step waits for the earlier step's answer.";
    if (!APPROVABLE.includes(card.state) && card.state !== UNCERTAIN) return card.note || "This card isn't ready.";
    if (!card.target || !card.goal) return "Choose a session first.";
    if (card.targetLost && !card.sentText) return card.targetLost;     // never another session in its place
    return "";
  }

  busyWith(sid: string): boolean {
    return this.active === sid;
  }

  // ---- sending
  /** Sends an approved card, one card at a time; resolves to its final state. */
  dispatch(card: Card): Promise<string> {
    const run = this.queue.then(() => this.dispatchNow(card));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async dispatchNow(card: Card): Promise<string> {
    this.active = card.target?.sid ?? null;
    try {
      await this.send(card);
    } catch (e) {                             // never leave a card stuck "sending"
      this.set(card, FAILED, `Unexpected error: ${errorName(e)}`);
    } finally {
      this.active = null;
    }
    return card.state;
  }

  private set(card: Card, state: string, note: string): void {
    card.setState(state, note, this.options.clock());
    this.onChange(card);
  }

  /** Is the approved session still the same one (open, same process, terminal, provider, repository)? */
  private identityProblem(t: Target): string {
    const { store } = this.options;
    const s = store.find(t.sid);
    if (!s || !s.live) return `${t.name} has closed.`;
    if (s.pid !== t.pid || s.tty !== t.tty || s.agent !== t.agent) return `${t.name} is no longer the session this card was approved for.`;
    if ((store.gitRoot(s.cwd) || (s.cwd || "").replace(/\/+$/, "")) !== t.root) return `${t.name} now works in another folder.`;
    return "";
  }

  /** Why the approved session can't take the text right now ("" when it can). */
  private async sessionProblem(t: Target): Promise<string> {
    const problem = this.identityProblem(t);
    if (problem) return problem;
    const { status, doing } = this.options.store.find(t.sid)!.activity(this.options.clock());
    if (status === "input?") return `${t.name} is waiting for an answer (${doing}). Answer it first.`;
    if (status === "working") return `${t.name} is busy. Approve again when it's idle.`;
    return this.options.writer.problem(t);
  }

  private async send(card: Card): Promise<void> {
    const t = card.target!;
    const { store, writer, clock } = this.options;
    const changed = () => card.approved !== card.binding();
    if (changed()) return this.set(card, BLOCKED, "The prompt or session changed. Approve it again.");
    const problem = await this.sessionProblem(t);
    if (problem) return this.set(card, BLOCKED, `${problem} Nothing was sent.`);
    if (changed()) return this.set(card, BLOCKED, "Its approval was taken back. Nothing was sent.");   // while the session was checked

    const text = card.prompt();
    this.mark(card, text);
    card.sendingText = text;
    this.onChange(card);                      // on disk before anything reaches the terminal
    const typed = await writer.type(t, text);
    if (!typed.ok && !typed.written) {
      card.sendingText = "";
      const cleared = typed.cleared ? " The text that was in its input box was cleared." : "";
      return this.set(card, FAILED, `Couldn't type into ${t.name}: ${typed.why}.${cleared}`);
    }
    card.sentText = text;
    card.sentAt = clock();
    card.sendingText = "";
    if (!typed.ok) {                          // it may be in the box: a retry must be the user's choice
      return this.set(card, UNCERTAIN, `Typed, but the text isn't on ${t.name}'s input line — nothing was submitted. `
        + "Check the session before retrying.");
    }
    this.set(card, STAGED, `Typed into ${t.name}'s input box${typed.cleared ? ", in place of the text that was there." : "."}`);
    store.addFlow(clock(), t.sid, t.name, "dash", [...`[${card.project}] ${card.goal}`].slice(0, 80).join(""));

    await store.refresh();                    // the same checks again right before the Enter
    const before = await this.sessionProblem(t);
    if (before) return this.set(card, BLOCKED, `${before} Not submitted — the text is in ${t.name}'s input box.`);
    const entered = await writer.submit(t);
    if (!entered.ok) return this.set(card, UNCERTAIN, `Couldn't press Enter in ${t.name} (${entered.why}); the text is in its input box.`);
    this.set(card, SUBMITTED, `Submitted to ${t.name}; waiting for it to record the prompt.`);
    store.addFlow(clock(), t.sid, t.name, "enter", "");
    if (await this.waitForRecord(card)) return this.set(card, DELIVERED, `${t.name} recorded the prompt.`);
    if (!store.find(t.sid)?.main) {
      return this.set(card, UNCERTAIN, `Submitted, but terminALL can't see ${t.name}'s history, so it can't confirm the `
        + "prompt arrived. Check it with /focus before retrying.");
    }
    this.set(card, UNCERTAIN, `Submitted, but ${t.name} hasn't recorded the prompt yet — check the session before retrying.`);
  }

  /** Notes where the session's record stands right before typing: prompts with the same text that are already
   *  there, and the record's latest time. Delivery and the answer are matched after it. */
  private mark(card: Card, text: string): void {
    const want = squeeze(text);
    const turns = this.turns(card);
    card.sentBefore = turns.filter((t) => t.role === "user" && squeeze(t.text) === want).map((t) => t.ts);
    card.sentFloor = turns.reduce((top, t) => Math.max(top, t.ts), 0);
  }

  /** The turns of the card's session's main record ([] when it has none). */
  turns(card: Card): Turn[] {
    const s = card.target ? this.options.store.find(card.target.sid) : undefined;
    return s?.main ? [...s.main.turns] : [];
  }

  /** Has the session recorded exactly this prompt, once, after the point it was sent at? */
  recorded(card: Card): boolean {
    return findPrompt(card, this.turns(card)).index !== null;
  }

  private async waitForRecord(card: Card): Promise<boolean> {
    const limit = this.options.confirmWait ?? CONFIRM_WAIT;
    for (let waited = 0; ; waited += CONFIRM_STEP) {
      await this.options.store.refresh();     // a first prompt creates the transcript, and links a Codex window
      if (this.recorded(card)) return true;
      if (waited >= limit) return false;
      await this.options.sleep(CONFIRM_STEP);
    }
  }
}
