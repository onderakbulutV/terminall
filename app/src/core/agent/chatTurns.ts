// How the turn after a delivered prompt stands in its session, read from the session's own record: the evidence a
// chain waits for before it hands an answer on, and an agent before it reads a report. Reads only.
import { RAW_IDLE, RAW_SHELL } from "../claude/session";
import type { ChatWorld } from "./chatWorld";
import { DELIVERED, findPrompt, isBackground, type Card } from "./drafts";

export const DONE = "done", BUSY = "busy", UNSEEN = "unseen", CLOSED = "closed", AMBIGUOUS = "ambiguous",
  INTERRUPTED = "interrupted", SILENT = "silent";
/** A turn that won't go on by itself, so the chain waits for you. A delivered step's prompt that its session's
 *  record no longer shows (unseen) is one too: nothing would ever end that wait. */
export const STOPPED_TURNS: readonly string[] = [CLOSED, AMBIGUOUS, INTERRUPTED, SILENT, UNSEEN];
export const SETTLED = 3;     // seconds an earlier step's session must stay idle before its answer is taken
export const QUIET = 60;      // seconds idle with no answer before the next step says so

export interface Turn {
  outcome: string;
  texts: string[];            // the assistant texts after the prompt, up to the next prompt
}

/** Reads turns; remembers when each card's session was first seen idle after it. */
export class TurnReader {
  private readonly idleSince = new Map<string, number>();

  constructor(private readonly world: ChatWorld, private readonly clock: () => number, private readonly settled = SETTLED) {}

  /** DONE needs the turn over (the session idle for SETTLED seconds), not interrupted, and some text written. A
   *  background run's turn is over when the run is: its answer came with its end. */
  turn(card: Card): Turn {
    if (isBackground(card.target)) {
      if (card.state !== DELIVERED) return { outcome: BUSY, texts: [] };
      return card.runAnswer.trim() ? { outcome: DONE, texts: [card.runAnswer] } : { outcome: SILENT, texts: [] };
    }
    const s = card.target ? this.world.find(card.target.sid) : undefined;
    if (!s || !s.live) return { outcome: CLOSED, texts: [] };
    const turns = s.main ? [...s.main.turns] : [];
    const idle = s.status === RAW_IDLE || s.status === RAW_SHELL;   // "shell": over, only a background command runs
    const interrupt = s.main?.lastInterrupt ?? 0;
    const { index, ambiguous } = findPrompt(card, turns);
    if (ambiguous) return { outcome: AMBIGUOUS, texts: [] };
    if (index === null) return { outcome: UNSEEN, texts: [] };
    const texts: string[] = [];
    for (const t of turns.slice(index + 1)) {
      if (t.role === "user") break;
      texts.push(t.text);
    }
    if (interrupt >= turns[index].ts) return { outcome: INTERRUPTED, texts };   // both times from the session's record
    if (!idle) {
      this.idleSince.delete(card.id);
      return { outcome: BUSY, texts };
    }
    if (!this.idleSince.has(card.id)) this.idleSince.set(card.id, this.clock());
    const first = this.idleSince.get(card.id)!;
    if (!texts.some((t) => t.trim())) return { outcome: this.clock() - first > QUIET ? SILENT : BUSY, texts };
    if (this.clock() - first < this.settled) return { outcome: BUSY, texts };
    return { outcome: DONE, texts };
  }

  forget(cardId: string): void {
    this.idleSince.delete(cardId);
  }
}

/** The answer's texts as one text, as it is handed on. */
export const joined = (texts: readonly string[]): string => texts.map((t) => t.trim()).filter(Boolean).join("\n\n");
