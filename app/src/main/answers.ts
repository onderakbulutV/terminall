// Answering a question on a session's screen. The dashboard thread checks the answer against a fresh read of the
// screen and returns the keys; this writes them to the session's terminal, then asks what the answer did. Only
// one answer to the same question is on its way at a time, until its result is read.
import type { AnswerOutcome, AnswerRequest, PreparedAnswer } from "@shared/questions";

/** How long after writing the screen is read again to tell what the answer did. */
export const AFTER_SEND_READ_MS = 800;

export interface AnswerSteps {
  /** The keys to write, checked against the screen as it is now (the "answerInput" query). */
  prepare(request: AnswerRequest): Promise<PreparedAnswer>;
  write(terminal: string, data: string): void;
  wait(ms: number): Promise<void>;
  /** What the answer did (the "answerResult" query). */
  result(request: AnswerRequest): Promise<AnswerOutcome>;
}

export class AnswerService {
  private readonly busy = new Map<string, string>();     // question -> the session answering it

  constructor(private readonly steps: AnswerSteps) {}

  async answer(request: AnswerRequest): Promise<AnswerOutcome> {
    const key = `${request.sid}\n${request.fingerprint}`;     // the same question only: the next may be answered at once
    const name = this.busy.get(key);
    if (name !== undefined) return onItsWay(name);
    const prepared = await this.steps.prepare(request);
    if (!prepared.ok) return prepared.outcome;
    if (this.busy.has(key)) return onItsWay(prepared.name);
    this.busy.set(key, prepared.name);
    try {
      let outcome: Promise<AnswerOutcome>;
      try {
        this.steps.write(prepared.terminal, prepared.input);
        await this.steps.wait(AFTER_SEND_READ_MS);
      } finally {
        outcome = this.steps.result(request);          // always asked: it also lets the dashboard take the next answer
      }
      return await outcome;
    } finally {
      this.busy.delete(key);
    }
  }
}

const onItsWay = (name: string): AnswerOutcome =>
  ({ ok: false, message: `${name}: an answer is already on its way — not sent again`, severity: "warning" });

/** An answer request as the dashboard takes it, whatever the window sent; null when it isn't one. */
export function validRequest(value: unknown): AnswerRequest | null {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof v.sid !== "string" || typeof v.fingerprint !== "string" || !Number.isInteger(v.row)) return null;
  return { sid: v.sid, fingerprint: v.fingerprint, row: v.row as number, text: typeof v.text === "string" ? v.text.slice(0, 4000) : "" };
}
