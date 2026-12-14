// Chains: one session's answer feeds the next step. Called after every refresh: a late record confirms an uncertain
// delivery (reconcile), a finished step's answer is attached to the next (advance), and a chain whose last turn is
// over is marked finished (complete). While a chain is under way, approvals pause (executing). Reads sessions'
// records only; nothing here types.
import type { BackgroundRuns } from "./chatRuns";
import { AMBIGUOUS, CLOSED, DONE, INTERRUPTED, joined, SILENT, STOPPED_TURNS, UNSEEN, type TurnReader } from "./chatTurns";
import type { Dispatcher } from "./dispatch";
import { attach, AWAITING, CHAIN_AUTO, check, DELIVERED, findPrompt, IN_FLIGHT, isBackground, NEEDS_INPUT, targetLabel, UNCERTAIN,
  WAITING, type Card } from "./drafts";

/** What reconcile() uses of the chat. */
interface Reconciling {
  readonly cards: readonly Card[];
  readonly dispatcher: Pick<Dispatcher, "turns">;
  readonly clock: () => number;
  save(): void;
}

/** What answerOf() uses of the chat: the sessions' turns, and where it notes how each stood. */
interface Answering {
  readonly turns: Pick<TurnReader, "turn">;
  readonly lastTurn: Pick<Map<string, string>, "set">;
}

/** What advance() uses of the chat. */
interface Advancing extends Answering {
  readonly cards: readonly Card[];
  readonly clock: () => number;
  find(cardId: string): Card | undefined;
  approveCard(card: Card): boolean;
  save(): void;
}

/** What complete() uses of the chat. */
interface Completing {
  readonly cards: readonly Card[];
  readonly turns: Pick<TurnReader, "turn">;
  readonly lastTurn: Pick<Map<string, string>, "set">;
  readonly clock: () => number;
  save(): void;
}

/** What executing() uses of the chat. */
interface Executing {
  readonly cards: readonly Card[];
  readonly runs: { readonly runs: Pick<BackgroundRuns["runs"], "has"> };
  readonly lastTurn: Pick<Map<string, string>, "get">;
}

/** Why approvals are paused: the chain under way. */
export interface Paused {
  chain: string;
  step: number;
  steps: number;
  reason: string;
}

/** Each chain's cards in step order; chains in the order their cards are listed (newest first). */
export function chainsOf(cards: readonly Card[]): Map<string, Card[]> {
  const out = new Map<string, Card[]>();
  for (const c of cards) if (c.chain) out.set(c.chain, [...(out.get(c.chain) ?? []), c]);
  for (const list of out.values()) list.sort((a, b) => a.step - b.step);
  return out;
}

/** Every step of the chain is still kept: one first step, and every other step after a step of the chain, one step
 *  further on (two steps can wait for the same answer). */
export function isWhole(cards: readonly Card[]): boolean {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const first = cards.filter((c) => !c.after);
  return first.length === 1 && first[0].step === 1
    && cards.every((c) => !c.after || (byId.has(c.after) && c.step === byId.get(c.after)!.step + 1));
}

/** A chain's last steps: those no other step waits for (one, unless two steps need the same answer). */
export function endsOf(cards: readonly Card[]): Card[] {
  const waited = new Set(cards.map((c) => c.after));
  return cards.filter((c) => !waited.has(c.id));
}

/** Cards whose delivery was uncertain and whose prompt has now shown up in their session's record (once, after the
 *  point it was sent at) become delivered. */
export function reconcile(chat: Reconciling): Card[] {
  const done: Card[] = [];
  for (const card of chat.cards.filter((c) => c.state === UNCERTAIN && c.sentText && c.target)) {
    const { index, ambiguous } = findPrompt(card, chat.dispatcher.turns(card));
    const name = card.target!.name;
    if (index !== null) {
      card.setState(DELIVERED, `${name} recorded the prompt (confirmed later).`, chat.clock());
      done.push(card);
    } else if (ambiguous && !card.note.includes("more than once")) {
      card.setState(UNCERTAIN, `The prompt appears more than once in ${name}'s record — check the session; terminALL `
        + "won't guess which one this card sent.", chat.clock());
    }
  }
  if (done.length) chat.save();
  return done;
}

/** Attaches each finished step's answer to the step after it. Returns the steps that became ready, with true for
 *  those approved to go at once (an automatic chain). */
export function advance(chat: Advancing): [Card, boolean][] {
  const out: [Card, boolean][] = [];
  const waiting = chat.cards.filter((c) => c.after && !c.input && c.chainMode && c.state === WAITING);
  for (const card of waiting) {
    const prev = chat.find(card.after);
    if (!prev || prev.state !== DELIVERED || !prev.target) continue;
    const { answer, note } = answerOf(chat, prev);
    if (answer === null) {
      if (note && note !== card.note) card.setState(WAITING, note, chat.clock());
      continue;
    }
    attach(card, answer, targetLabel(prev.target));
    card.state = NEEDS_INPUT;
    check(card, chat.clock());
    if (card.state !== AWAITING) continue;
    // a cut answer is never sent unseen: the user approves that step
    const auto = card.chainMode === CHAIN_AUTO && !card.inputCut && chat.approveCard(card);
    if (card.chainMode === CHAIN_AUTO && card.inputCut) {
      card.setState(AWAITING, `Step ${card.step - 1}'s answer was too long and its start was cut — check it, then approve `
        + "this step.", chat.clock());
    }
    out.push([card, auto]);
  }
  if (out.length) chat.save();
  return out;
}

/** The session's whole answer to the step it was sent, once its turn is over, or why it isn't there yet. */
function answerOf(chat: Answering, prev: Card): { answer: string | null; note: string } {
  if (isBackground(prev.target)) {                 // a background run's answer came with its end
    chat.lastTurn.set(prev.id, prev.runAnswer ? DONE : SILENT);
    if (prev.runAnswer) return { answer: prev.runAnswer, note: "" };
    return { answer: null, note: `Step ${prev.step} finished in the background without an answer — nothing to attach.` };
  }
  const { outcome, texts } = chat.turns.turn(prev);
  chat.lastTurn.set(prev.id, outcome);
  const name = prev.target!.name, n = prev.step;
  if (outcome === DONE) return { answer: joined(texts), note: "" };
  const notes: Record<string, string> = {
    [CLOSED]: `${name} closed before it answered step ${n} — its answer can't be attached.`,
    [AMBIGUOUS]: `Step ${n}'s prompt appears more than once in ${name}'s record, so terminALL can't tell which answer `
      + "belongs to it. Check that session, then remove this step or draft it again.",
    [UNSEEN]: `Waiting to find step ${n}'s prompt in ${name}'s record.`,
    [INTERRUPTED]: `Step ${n} was interrupted in ${name}, so its answer may be partial and isn't attached. Remove this `
      + "step, and draft it again once that session has a complete answer.",
    [SILENT]: `${name} hasn't written an answer to step ${n} — nothing to attach yet.`,
  };
  return { answer: null, note: notes[outcome] ?? `Waiting for ${name} to finish step ${n}.` };
}

/** Once every step of a chain was delivered, marks each of its last steps finished when its turn is over in its
 *  session (the evidence advance() waits for). Kept on those steps, so a finished chain stays finished after a
 *  restart and once the session closes. A chain with steps no longer kept is never marked. */
export function complete(chat: Completing): Card[] {
  const last = [...chainsOf(chat.cards).values()]
    .filter((cards) => isWhole(cards) && cards.every((c) => c.state === DELIVERED))
    .flatMap((cards) => endsOf(cards).filter((c) => !c.finished && c.target));
  const done: Card[] = [];
  for (const card of last) {
    const { outcome } = chat.turns.turn(card);
    chat.lastTurn.set(card.id, outcome);
    if (outcome === DONE && card.state === DELIVERED && !card.finished) {
      card.finished = chat.clock();
      done.push(card);
    }
  }
  if (done.length) chat.save();
  return done;
}

/** The chain under way right now, if one is: while it is, no card or chain is approved, so nothing else starts in
 *  the middle of it. A chain is under way while one of its steps is being sent or runs in the background, and while
 *  the turn after a delivered step is still going, until its answer has been handed to the next step or its last
 *  turn is over. A chain waiting for you (an approval, a retry, a closed or interrupted session) is not. */
export function executing(chat: Executing): Paused | null {
  for (const [chain, cards] of chainsOf(chat.cards)) {
    const ends = isWhole(cards) && cards.every((c) => c.state === DELIVERED);
    const busy = cards.find((c) => {
      if (IN_FLIGHT.includes(c.state) || chat.runs.runs.has(c.id)) return true;
      if (c.state !== DELIVERED || !c.target || c.finished || STOPPED_TURNS.includes(chat.lastTurn.get(c.id) ?? "")) return false;
      const next = cards.filter((w) => w.after === c.id);
      const handingOn = next.some((w) => w.state === WAITING && w.chainMode && !w.input);
      return handingOn || (ends && !next.length);
    });
    if (!busy) continue;
    const where = busy.project || (busy.target ? busy.target.name : "a project");
    return { chain, step: busy.step, steps: cards.length,
      reason: `Approvals are paused while step ${busy.step} of ${cards.length} of the chain for ${where} is running. `
        + "They come back once it has finished or needs you." };
  }
  return null;
}
