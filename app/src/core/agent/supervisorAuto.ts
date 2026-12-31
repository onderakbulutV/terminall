// Auto mode's answers, so that an agent's work goes on while you are away: what its step's background run asks is allowed,
// as you would with Allow, unless the safety check stops it. Then it is turned down, with why, and the agent goes on another
// way. Only a push, a pull request and a merge wait for you, and those not when you let the agent (safetyShare.ts).
import type { AgentGithub } from "@shared/agent";
import type { AgentChat } from "./chat";
import { ASKING, workFolder, type Card, type RunApproval } from "./drafts";
import { type Mission } from "./missions";
import { currentCards } from "./pieceState";
import { envelope, NOTE, SUPERVISOR, TERMINALL } from "./protocol";
import { askedCommand, check } from "./safety";
import { realShare, shareVerdict, type ShareEnv } from "./safetyShare";
import type { PathEnv } from "./safetyPaths";
import { AUTO_ALLOWED, AUTO_DENIED, AUTO_HELD } from "./supervisorSystem";

/** A request to answer: the agent, its card, the request and what it asks; `why` when it is turned down. */
export interface Allow {
  why?: string;
  mission: Mission;
  card: string;
  request: string;
  what: string;
}

export class AutoMode {
  /** (card, request) auto mode left for you -> why. */
  private readonly held = new Map<string, string>();
  /** (card, request) what the GitHub rule said of it, under which choice. */
  private readonly asked = new Map<string, { github: AgentGithub; why: string | null }>();
  /** What auto mode just left for you, to be told once. */
  private fresh: { mission: Mission; what: string; why: string }[] = [];

  constructor(private readonly chat: AgentChat, private readonly paths: PathEnv, private readonly clock: () => number,
    private readonly share: ShareEnv = realShare) {}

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
      const key = keyOf(card.id, a.id);
      const shared = this.shared(m, a, workFolder(card), key);
      const why = shared ?? check(a.kind ?? "", a.title, a.detail ?? "", workFolder(card), this.paths, a);
      if (!why) {
        allow.push({ mission: m, card: card.id, request: a.id, what: a.title });
      } else if (shared === null) {
        allow.push({ mission: m, card: card.id, request: a.id, what: a.title, why });
      } else if (!this.held.has(key)) {
        this.held.set(key, why);
        this.fresh.push({ mission: m, what: a.title, why });
        m.add(envelope(NOTE, TERMINALL, SUPERVISOR, m.round,
          { text: `${AUTO_HELD} ${a.title} — ${why}. Allow or deny it yourself.`, ...(step ? { step } : {}) }, this.clock()));
      }
    }
    return allow;
  }

  /** What you let this agent do on GitHub: "" allows it, null when it asks for something else. Git is asked once for each. */
  private shared(m: Mission, a: RunApproval, root: string, key: string): string | null {
    const kept = this.asked.get(key);
    if (kept?.github === m.github) return kept.why;
    const command = askedCommand(a.kind ?? "", a.title, a.detail ?? "", a);
    const why = command ? shareVerdict(command, m.github, m.branch, root, this.paths, this.share, a.cwd) : null;
    this.asked.set(key, { github: m.github, why });
    return why;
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

  /** Allows each request as you would with Allow, or turns it down, and writes each one in the agent's log. Returns how many. */
  allow(asked: readonly Allow[]): number {
    let done = 0;
    for (const { mission, card, request, what, why } of asked) {
      if (!("ok" in this.chat.answerRun(card, request, !why, why && turnedDown(why)))) continue;
      done++;
      mission.add(envelope(NOTE, TERMINALL, SUPERVISOR, mission.round, { text: why ? `${AUTO_DENIED} ${what} — ${why}.` : `${AUTO_ALLOWED} ${what}.` }, this.clock()));
    }
    return done;
  }
}

/** What the agent is told, so that it goes on instead of waiting. */
const turnedDown = (why: string): string => `terminALL's auto mode turned this down because ${why}. The developer is away, so nobody can allow it: don't ask, and don't try the same thing another way around this rule. `
  + "Go on with a way that stays inside the project and doesn't need it. If there is none, leave that part out, finish the rest, and say in your answer what was left out and why. "
  + "A push, a pull request or a merge is only possible as a command of its own, with a pull request's description in a file (--body-file, its path written out).";

const keyOf = (card: string, request: string): string => `${card}\n${request}`;
