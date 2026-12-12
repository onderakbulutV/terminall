// What voice input needs from the thing that listens (the Swift helper, the demo, or a test's fake), and the
// clock its timeouts run on.
import type { VoiceLocale } from "./options";

/** Why a recording couldn't start: the state it ends in. */
export type RefusedState = "denied" | "unavailable" | "error";

/** What the engine reports about one recording, by the id it was started with. */
export type VoiceEvent =
  | { id: string; kind: "listening" }                         // the microphone is open
  | { id: string; kind: "level"; level: number }              // 0 to 1, while listening
  | { id: string; kind: "partial"; text: string }             // the words heard so far
  | { id: string; kind: "final"; text: string }               // the last words are in
  | { id: string; kind: "error"; message: string }            // recognition stopped
  | { id: string; kind: "refused"; state: RefusedState; message: string }; // it never started

/** Listens for one recording at a time. Every call returns at once; what happens comes back as events.
 *  Calls about an id that has ended (or never started) are ignored. */
export interface VoiceEngine {
  /** Checks the language and the permissions, then opens the microphone (or refuses). */
  start(id: string, locale: VoiceLocale): void;
  /** Releases the microphone; the final text follows. */
  stop(id: string): void;
  /** Releases the microphone and drops the recognition. */
  cancel(id: string): void;
  onEvent(listener: (event: VoiceEvent) => void): void;
  /** No more recordings: everything it holds is let go. */
  close(): void;
}

/** Time in seconds, and a way to run something later (returns a function that calls it off). */
export interface Clock {
  now(): number;
  after(seconds: number, run: () => void): () => void;
}

export const systemClock: Clock = {
  now: () => performance.now() / 1000,
  after: (seconds, run) => {
    const timer = setTimeout(run, seconds * 1000);
    return () => clearTimeout(timer);
  },
};
