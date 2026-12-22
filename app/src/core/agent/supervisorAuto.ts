// Auto mode's answers: an agent in auto mode allows what its step's background run asks, as you would with Allow,
// unless the safety check stops it; then the request is left for you, said once in the agent's log.
import type { AgentChat } from "./chat";
import { ASKING, workFolder, type Card } from "./drafts";
import { type Mission } from "./missions";
import { currentCards } from "./pieceState";
import { envelope, NOTE, SUPERVISOR, TERMINALL } from "./protocol";
import { check } from "./safety";
import type { PathEnv } from "./safetyPaths";
import { AUTO_ALLOWED, AUTO_HELD } from "./supervisorSystem";

/** A request to allow: the agent, its card, the request and what it asks. */
export interface Allow {
  mission: Mission;
  card: string;
  request: string;
  what: string;
}

export class AutoMode {
  /** (card, request) auto mode left for you -> why. */
  private readonly held = new Map<string, string>();
  /** What auto mode just left for you, to be told once. */
  private fresh: { mission: Mission; what: string; why: string }[] = [];

  constructor(private readonly chat: AgentChat, private readonly paths: PathEnv, private readonly clock: () => number) {}

  /** What the runs of the agent's step, or of its steps that run side by side, ask, to allow. A request the safety
   *  check stops is left for you instead, once written in the agent's log. */
  answers(m: Mission): Allow[] {
    return currentCards(this.chat, m).flatMap((card) => this.answersOf(m, card));
  }

  private answersOf(m: Mission, card: Card): Allow[] {
    if (!m.autoFor(card.slot) || card.state !== ASKING || !this.chat.runs.runs.has(card.id)) return [];
    const allow: Allow[] = [];
    const step = m.pieces.find((p) => p.card === card.id)?.id;
    for (const a of card.runApprovals) {
      const why = check(a.kind ?? "", a.title, a.detail ?? "", workFolder(card), this.paths, a);
      const key = keyOf(card.id, a.id);
      if (!why) {
        allow.push({ mission: m, card: card.id, request: a.id, what: a.title });
      } else if (!this.held.has(key)) {
        this.held.set(key, why);
        this.fresh.push({ mission: m, what: a.title, why });
        m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round,
          { text: `${AUTO_HELD} ${a.title} — ${why}. Allow or deny it yourself.`, ...(step ? { step } : {}) }, this.clock()));
      }
    }
    return allow;
  }

  /** The requests auto mode left for you since the last call. */
  takeHeld(): { mission: Mission; what: string; why: string }[] {
    const out = this.fresh;
    this.fresh = [];
    return out;
  }

  /** The requests of the agent's current step that auto mode left for you. */
  heldOf(m: Mission, card: Card | undefined): { id: string; why: string }[] {
    if (!card || !m.autoFor(card.slot)) return [];
    return card.runApprovals.filter((a) => this.held.has(keyOf(card.id, a.id)))
      .map((a) => ({ id: a.id, why: this.held.get(keyOf(card.id, a.id))! }));
  }

  /** Allows each request as you would with Allow, and writes each one in the agent's log. Returns how many. */
  allow(asked: readonly Allow[]): number {
    let done = 0;
    for (const { mission, card, request, what } of asked) {
      if (!("ok" in this.chat.answerRun(card, request, true))) continue;
      done++;
      mission.add(envelope(NOTE, TERMINALL, SUPERVISOR, mission.round, { text: `${AUTO_ALLOWED} ${what}.` }, this.clock()));
    }
    return done;
  }
}

const keyOf = (card: string, request: string): string => `${card}\n${request}`;
