// Which question each waiting session shows on its screen, read again on every refresh (the Python store's
// _refresh_questions). Only the app's own terminals can be read; a screen that can't be read this time keeps
// the question seen last (answering reads the screen again anyway).
import type { Session } from "../claude/session";
import { parseCodexQuestion } from "../codex/questions";
import { isWaiting } from "./answer";
import { parseQuestion } from "./parse";
import type { Question } from "./question";
import { parseFor } from "./view";

/** What a terminal shows now, by its tty; undefined when terminALL can't read it. */
export type ScreenOf = (tty: string) => string | undefined;

/** Codex's parser, falling back to Claude Code's for a prompt it doesn't know (as CodexSessions reads them). */
const readCodex = (screen: string) => parseCodexQuestion(screen, parseQuestion);

/** The question on a session's screen right now (null when there is none or the screen can't be read). */
export function readQuestion(session: Pick<Session, "agent" | "tty">, screenOf: ScreenOf): Question | null {
  const screen = screenOf(session.tty);
  return screen === undefined ? null : parseFor(session.agent, screen, readCodex);
}

export class SessionQuestions {
  private questions = new Map<string, Question>();

  /** Reads the screens of the sessions that wait for an answer. */
  refresh(sessions: Session[], screenOf: ScreenOf): void {
    const next = new Map<string, Question>();
    for (const s of sessions) {
      if (!isWaiting(s)) continue;
      const kept = this.questions.get(s.sid);
      const question = screenOf(s.tty) === undefined ? kept : readQuestion(s, screenOf);
      if (question) next.set(s.sid, question);
    }
    this.questions = next;
  }

  /** The question a session asks, only while it is open and waiting for an answer. */
  find(session: Session | undefined): Question | null {
    return session && isWaiting(session) ? (this.questions.get(session.sid) ?? null) : null;
  }
}
