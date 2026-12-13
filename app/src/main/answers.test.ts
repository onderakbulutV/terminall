import { describe, expect, it } from "vitest";
import type { AnswerOutcome, AnswerRequest, PreparedAnswer } from "@shared/questions";
import { AFTER_SEND_READ_MS, AnswerService, validRequest } from "./answers";

const request: AnswerRequest = { sid: "s1", fingerprint: "f1", row: 1, text: "" };
/** Lets the pending promises run (the service reaches its wait). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const answered: AnswerOutcome = { ok: true, message: "↵ demo: answered “2. No”", severity: "information" };

/** An answer service whose wait ends when `release()` is called; it records what it wrote and waited. */
function service(prepared: PreparedAnswer = { ok: true, terminal: "t1", input: "\x1b[B\r", name: "demo" }) {
  const writes: [string, string][] = [];
  const waits: number[] = [];
  let release = () => {};
  const answers = new AnswerService({
    prepare: async () => prepared,
    write: (terminal, data) => writes.push([terminal, data]),
    wait: (ms) => {
      waits.push(ms);
      return new Promise((resolve) => { release = resolve; });
    },
    result: async () => answered,
  });
  return { answers, writes, waits, release: () => release() };
}

describe("answering from the main process", () => {
  it("writes the keys to the session's terminal, waits, then says what the answer did", async () => {
    const s = service();
    const done = s.answers.answer(request);
    await settle();
    s.release();
    expect(await done).toEqual(answered);
    expect(s.writes).toEqual([["t1", "\x1b[B\r"]]);
    expect(s.waits).toEqual([AFTER_SEND_READ_MS]);
  });

  it("doesn't send a second answer to the same question while the first is on its way", async () => {
    const s = service();
    const first = s.answers.answer(request);
    await settle();
    const second = await s.answers.answer(request);
    expect(second).toEqual({ ok: false, message: "demo: an answer is already on its way — not sent again", severity: "warning" });
    s.release();
    await first;
    expect(s.writes).toHaveLength(1);
    const third = s.answers.answer(request);              // once the result is read, the next one may go
    await settle();
    s.release();
    expect(await third).toEqual(answered);
    expect(s.writes).toHaveLength(2);
  });

  it("writes nothing when the dashboard refuses the answer", async () => {
    const refused: AnswerOutcome = { ok: false, message: "No such choice", severity: "error" };
    const s = service({ ok: false, outcome: refused });
    expect(await s.answers.answer(request)).toEqual(refused);
    expect(s.writes).toEqual([]);
  });

  it("takes only a well-formed request from the window", () => {
    expect(validRequest({ sid: "s1", fingerprint: "f1", row: 2, text: "hi" })).toEqual({ sid: "s1", fingerprint: "f1", row: 2, text: "hi" });
    expect(validRequest({ sid: "s1", fingerprint: "f1", row: 1.5 })).toBeNull();
    expect(validRequest({ sid: 1, fingerprint: "f1", row: 0 })).toBeNull();
    expect(validRequest(null)).toBeNull();
    expect(validRequest({ sid: "s1", fingerprint: "f1", row: 0, text: 5 })?.text).toBe("");
  });
});
