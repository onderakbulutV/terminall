// The answer view's queries: the question a session asks ("question"), and answering it in two steps for the main
// process ("answerInput": the keys to write, checked against a fresh screen; "answerResult": what the answer did,
// read from the screen shortly after). Nothing here writes to a terminal.
import { agentShort } from "@shared/agents";
import type { AnswerOutcome, AnswerRequest, AnswerSeverity, AskedQuestion, PreparedAnswer } from "@shared/questions";
import { RAW_WAITING, type Session } from "../claude/session";
import { answerResult, checkAnswer, confirmAnswer, type Notice } from "../questions/answer";
import { answerable, fingerprint, questionPrompt, questionTitle, type Question } from "../questions/question";
import { questionView } from "../questions/view";
import { readQuestion, type ScreenOf, type SessionQuestions } from "../questions/watch";

/** An answer written to a terminal, until its result is read: the question it answered and the choice. */
interface Pending {
  seen: Question;
  row: number;
  text: string;
  /** What was picked, for the live feed ("3. No"). */
  picked: string;
}

/** Answers on their way, by session and question fingerprint. */
export type PendingAnswers = Map<string, Pending>;

export interface QuestionContext {
  sessions: Session[];
  questions: SessionQuestions;
  /** What a tty's terminal shows (the main process sends a fresh copy right before an answer). */
  screenOf: ScreenOf;
  /** The app's terminal on a tty. */
  terminalOf(tty: string): string | undefined;
  pending: PendingAnswers;
  /** Notes an answer in the live feed ("answered"); absent where there is no feed. */
  noteAnswer?(s: Session, picked: string): void;
}

const SEVERITY: Record<Notice["severity"], AnswerSeverity> = { info: "information", warning: "warning", error: "error" };
const outcome = (ok: boolean, notice: Notice): AnswerOutcome => ({ ok, message: notice.message, severity: SEVERITY[notice.severity] });
const refuse = (message: string): PreparedAnswer => ({ ok: false, outcome: { ok: false, message, severity: "warning" } });
const pendingKey = (sid: string, fp: string) => `${sid}\n${fp}`;

/** The question session `sid` shows, or why there is none to answer here. */
export function askedQuestion(sid: string, ctx: Pick<QuestionContext, "sessions" | "questions">): AskedQuestion {
  const s = ctx.sessions.find((x) => x.sid === sid);
  const q = ctx.questions.find(s);
  if (s && q && !answerable(s.agent, q)) {
    const why = q.note ? ` (${q.note})` : "";
    return { asking: false, reason: `${s.name} is asking: ${questionPrompt(q) || questionTitle(q)} — terminALL can't answer ` +
      `this ${agentShort(s.agent)} prompt${why}; /focus opens its window` };
  }
  if (s && q) return { asking: true, view: questionView(s, q) };
  if (s?.live && s.status === RAW_WAITING) {
    return { asking: false, reason: `${s.name} is waiting for an answer, but terminALL can't read its question here ` +
      "(only the terminals inside terminALL can be read) — /focus opens its window" };
  }
  return { asking: false, reason: `${s ? s.name : "This row"} isn't asking anything right now` };
}

/** Step 1 and 2 of answering: the request is checked, then confirmed against the screen as it is now. Only one
 *  answer to the same question is on its way at a time: the next is refused until answerOutcome read its result. */
export function prepareAnswer(req: AnswerRequest, ctx: QuestionContext): PreparedAnswer {
  const s = ctx.sessions.find((x) => x.sid === req.sid);
  const seen = ctx.questions.find(s);
  if (!s || !seen || fingerprint(seen) !== req.fingerprint) {
    return refuse("The question on screen changed — not answered. Check it and pick again.");
  }
  const key = pendingKey(s.sid, req.fingerprint);
  if (ctx.pending.has(key)) return refuse(`${s.name}: an answer is already on its way — not sent again`);
  const checked = checkAnswer(s, seen, req.row, req.text);
  if (!checked.ok) return { ok: false, outcome: outcome(false, checked.notice) };
  const terminal = ctx.terminalOf(s.tty);
  if (terminal === undefined) return refuse(`${s.name} closed or moved to another window — not answered`);
  const confirmed = confirmAnswer(s.name, s.agent, seen, readQuestion(s, ctx.screenOf), req.row, checked.text);
  if (!confirmed.ok) return { ok: false, outcome: outcome(false, confirmed.notice) };
  ctx.pending.set(key, { seen, row: req.row, text: checked.text, picked: confirmed.picked });
  return { ok: true, terminal, input: confirmed.input, name: s.name };
}

/** Step 3: what the answer did, from the screen shortly after it was written. */
export function answerOutcome(req: AnswerRequest, ctx: Omit<QuestionContext, "questions" | "terminalOf">): AnswerOutcome {
  const key = pendingKey(req.sid, req.fingerprint);
  const sent = ctx.pending.get(key);
  ctx.pending.delete(key);
  const s = ctx.sessions.find((x) => x.sid === req.sid);
  if (!sent || !s) return { ok: true, message: "Answer sent", severity: "information" };
  ctx.noteAnswer?.(s, sent.picked);
  return outcome(true, answerResult(s.name, sent.seen, readQuestion(s, ctx.screenOf), sent.row, sent.text));
}
