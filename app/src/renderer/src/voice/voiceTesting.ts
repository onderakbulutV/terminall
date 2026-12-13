// A fake of window.terminall.voice as the main process answers (core/voice/voice.ts), and a clock for the polls.
// Every other call the page could make is a spy that must never be called: voice input never sends, types or drafts.
import type { VoiceReply, VoiceView } from "@shared/voice";
import type { VoiceCalls } from "./controller";
import { NOTHING_HEARD } from "./phases";

export const SENTENCES: Record<string, string> = {
  "en-US": "Add a test for the empty folder case and run the whole suite",
  "tr-TR": "Boş klasör durumu için bir test ekle ve bütün testleri çalıştır",
};
const SENDS = ["write", "send", "reply", "draft", "command", "answer", "stage"];
const UNKNOWN = { error: "This recording has ended or was replaced. Start a new one." };

interface FakeRecording {
  id: string;
  locale: string;
  state: VoiceView["state"];
  level: number;
  partial: string;
  text: string;
  message: string;
  words: number;
}

export interface FakeBridge extends VoiceCalls {
  calls: [string, string?][];
  recs: Map<string, FakeRecording>;
  sent: unknown[][];
  releaseStart: (() => void) | null;
  hear(id: string, words: string, level?: number): void;
  [spy: string]: unknown;
}

const active = (r: FakeRecording) => ["idle", "listening", "transcribing"].includes(r.state);

export function fakeBridge({ startDelay = false, refuse = null as Partial<FakeRecording> | null, demo = false } = {}): FakeBridge {
  let n = 0;
  const b = { calls: [], recs: new Map(), sent: [], releaseStart: null } as unknown as FakeBridge;
  for (const name of SENDS) b[name] = (...args: unknown[]) => { b.sent.push([name, ...args]); return Promise.resolve({}); };
  const view = (r: FakeRecording): VoiceView => ({ id: r.id, locale: r.locale as VoiceView["locale"], state: r.state, level: r.level,
    partial: r.partial, text: r.text, message: r.message, seconds: 0, maxSeconds: 60 });
  b.start = (locale?: string): Promise<VoiceReply> => {
    b.calls.push(["start", locale]);
    if (!locale || !SENTENCES[locale]) return Promise.resolve({ error: "Voice input works in English (en-US) and Turkish (tr-TR) only." });
    for (const r of b.recs.values()) if (active(r)) Object.assign(r, { state: "cancelled", partial: "" });
    const r: FakeRecording = { id: `rec${++n}`, locale, state: "idle", level: 0, partial: "", text: "", message: "", words: 0 };
    b.recs.set(r.id, r);
    const answer = view(r);
    if (refuse) Object.assign(r, refuse);
    else r.state = "listening";                     // the microphone opened by the next question
    if (startDelay) return new Promise((resolve) => { b.releaseStart = () => resolve(answer); });
    return Promise.resolve(answer);
  };
  b.state = (id: string): Promise<VoiceReply> => {
    b.calls.push(["state", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve(UNKNOWN);
    if (demo && r.state === "listening") {          // the demo engine: a word at a time
      const words = SENTENCES[r.locale].split(" ");
      r.words = Math.min(words.length, r.words + 1);
      r.partial = words.slice(0, r.words).join(" ");
      r.level = 0.25 + 0.5 * (r.words % 2);
    }
    if (r.state === "transcribing") Object.assign(r, { state: "done", text: r.partial, message: r.partial ? "" : NOTHING_HEARD });
    return Promise.resolve(view(r));
  };
  b.stop = (id: string): Promise<VoiceReply> => {
    b.calls.push(["stop", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve(UNKNOWN);
    if (r.state === "idle") Object.assign(r, { state: "done", text: "", message: NOTHING_HEARD });
    else if (r.state === "listening") Object.assign(r, { state: "transcribing", level: 0 });
    return Promise.resolve(view(r));
  };
  b.cancel = (id: string): Promise<VoiceReply> => {
    b.calls.push(["cancel", id]);
    const r = b.recs.get(id);
    if (!r) return Promise.resolve(UNKNOWN);
    if (active(r)) Object.assign(r, { state: "cancelled", partial: "", text: "" });
    return Promise.resolve(view(r));
  };
  b.hear = (id, words, level = 0.6) => { Object.assign(b.recs.get(id)!, { partial: words, level }); };
  return b;
}

export const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

/** A wait ends only when the test ticks, so no timer outlives a test. */
export function fakeClock(): { wait: () => Promise<void>; tick(times?: number): Promise<void> } {
  const waiting: (() => void)[] = [];
  return {
    wait: () => new Promise<void>((r) => { waiting.push(r); }),
    async tick(times = 1) {
      for (let i = 0; i < times; i++) {
        await flush();
        waiting.splice(0).forEach((r) => r());
        await flush();
      }
    },
  };
}
