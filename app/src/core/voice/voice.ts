// Voice input for the window: one recording at a time (there is one microphone), each known by an id the page
// asks about. The page starts a recording, asks for its state while it runs (the microphone level and the
// words heard so far) and stops or cancels it. The finished text is only handed back to the page: nothing is
// typed or sent from here, and what was said isn't kept or logged.
//
// A recording starts IDLE while the engine checks the language and the permissions and opens the microphone,
// then LISTENING; TRANSCRIBING after stop (the microphone is already off) until the last words are in. It ends
// DONE, CANCELLED, ERROR, DENIED or UNAVAILABLE.
import { randomUUID } from "node:crypto";
import { systemClock, type Clock, type VoiceEngine, type VoiceEvent } from "./engine";
import { CLOSED, couldntStart, NOTHING_HEARD, REPLACED, stoppedAfter, stoppedBecause, UNKNOWN, WRONG_LOCALE } from "./messages";
import { isVoiceLocale, type VoiceLocale } from "./options";

export type VoiceState = "idle" | "listening" | "transcribing" | "done" | "cancelled" | "error" | "denied" | "unavailable";
const ACTIVE: readonly VoiceState[] = ["idle", "listening", "transcribing"];

export const MAX_LISTEN = 60;   // seconds a recording listens before it stops by itself
export const FINAL_WAIT = 8;    // seconds after stop to wait for the last words; then the words heard so far are kept
export const KEPT = 10;         // ended recordings remembered, so the page can still read how one ended

/** A recording as the page reads it (voice_start, voice_state, voice_stop, voice_cancel). */
export interface VoiceView {
  id: string;
  locale: VoiceLocale;
  state: VoiceState;
  level: number;       // 0 to 1
  partial: string;     // the words heard so far
  text: string;        // the finished words, once DONE
  message: string;
  seconds: number;     // how long it has listened
  maxSeconds: number;
}

/** What every call returns: the recording, or why there is none. */
export type VoiceReply = VoiceView | { error: string };

export interface VoiceOptions {
  engine: VoiceEngine;
  clock?: Clock;
  newId?: () => string;
  maxListen?: number;
  finalWait?: number;
}

interface Recording {
  id: string;
  locale: VoiceLocale;
  state: VoiceState;
  level: number;
  partial: string;
  text: string;
  message: string;
  listeningSince: number;
  listened: number;
  stopTimer: () => void;    // calls off its pending timeout
}

const isActive = (state: VoiceState): boolean => ACTIVE.includes(state);
const idOf = (value: unknown): string => (typeof value === "string" ? value : "");
const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;
const nothing = (): void => {};

export class Voice {
  private readonly engine: VoiceEngine;
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly maxListen: number;
  private readonly finalWait: number;
  private readonly recordings = new Map<string, Recording>();   // oldest first
  private current: Recording | null = null;
  private closed = false;

  constructor(options: VoiceOptions) {
    this.engine = options.engine;
    this.clock = options.clock ?? systemClock;
    this.newId = options.newId ?? (() => randomUUID().replaceAll("-", ""));
    this.maxListen = options.maxListen ?? MAX_LISTEN;
    this.finalWait = options.finalWait ?? FINAL_WAIT;
    this.engine.onEvent((event) => this.heard(event));
  }

  // ------------------------------------------------------------------ the page's calls

  /** Starts a recording in `locale`, replacing (cancelling) one that is still running. */
  start(locale: unknown): VoiceReply {
    if (!isVoiceLocale(locale)) return { error: WRONG_LOCALE };
    if (this.closed) return { error: CLOSED };
    const old = this.current;
    if (old && isActive(old.state)) this.end(old, "cancelled", REPLACED);
    const rec = newRecording(this.newId(), locale);
    this.recordings.set(rec.id, rec);
    this.current = rec;
    this.forgetOld();
    try {
      this.engine.start(rec.id, locale);
    } catch (error) {
      this.end(rec, "error", couldntStart(error instanceof Error ? error.message : String(error)));
    }
    return this.view(rec);
  }

  /** Stops listening: the microphone is released now, and the text follows once the last words are in
   *  (TRANSCRIBING, then DONE). Stopping a recording that has ended changes nothing. */
  stop(recording: unknown): VoiceReply {
    const rec = this.recordings.get(idOf(recording));
    if (!rec) return { error: UNKNOWN };
    if (rec.state === "idle") this.end(rec, "done", NOTHING_HEARD);   // let go before the microphone opened
    else if (rec.state === "listening") this.toTranscribing(rec, "");
    return this.view(rec);
  }

  /** Stops and drops the words heard; the microphone is released. Cancelling an ended recording changes nothing. */
  cancel(recording: unknown): VoiceReply {
    const rec = this.recordings.get(idOf(recording));
    if (!rec) return { error: UNKNOWN };
    if (isActive(rec.state)) this.end(rec, "cancelled", "");
    return this.view(rec);
  }

  state(recording: unknown): VoiceReply {
    const rec = this.recordings.get(idOf(recording));
    return rec ? this.view(rec) : { error: UNKNOWN };
  }

  /** The window is closing: a running recording is cancelled, the engine let go, and no new one starts.
   *  Safe to call more than once. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    const rec = this.current;
    if (rec && isActive(rec.state)) this.end(rec, "cancelled", CLOSED);
    this.engine.close();
  }

  // ------------------------------------------------------------------ what the engine reports

  /** Anything about a recording that has ended (cancelled, replaced) is dropped. */
  private heard(event: VoiceEvent): void {
    const rec = this.recordings.get(event.id);
    if (!rec || !isActive(rec.state)) return;
    if (event.kind === "listening") {
      if (rec.state === "idle") this.toListening(rec);
    } else if (event.kind === "refused") {
      if (rec.state === "idle") this.end(rec, event.state, event.message);
    } else if (event.kind === "level") {
      if (rec.state === "listening") rec.level = clamp(event.level);
    } else if (event.kind === "partial") {
      if (rec.state !== "idle") rec.partial = event.text.trim();
    } else if (event.kind === "final") {
      if (rec.state === "idle") return;
      rec.partial = event.text.trim();
      this.end(rec, "done", "");
    } else {
      this.failed(rec, event.message);
    }
  }

  private failed(rec: Recording, why: string): void {
    if (rec.state === "transcribing") this.end(rec, "done", "");    // often "no speech": keep what was heard
    else if (rec.state === "listening") this.end(rec, "error", stoppedBecause(why));
    else this.end(rec, "error", couldntStart(why));
  }

  // ------------------------------------------------------------------ state changes

  private toListening(rec: Recording): void {
    rec.state = "listening";
    rec.listeningSince = this.clock.now();
    rec.stopTimer = this.clock.after(this.maxListen, () => {
      if (rec.state === "listening") this.toTranscribing(rec, stoppedAfter(this.maxListen));
    });
  }

  /** The microphone goes now; a recording whose last words don't come ends with the words heard so far. */
  private toTranscribing(rec: Recording, message: string): void {
    rec.state = "transcribing";
    rec.level = 0;
    rec.message = message;
    rec.listened = this.clock.now() - rec.listeningSince;
    rec.stopTimer();
    rec.stopTimer = this.clock.after(this.finalWait, () => {
      if (rec.state === "transcribing") this.end(rec, "done", "");
    });
    try {
      this.engine.stop(rec.id);
    } catch {
      this.release(rec.id);                // the microphone may already be gone; nothing to keep open
    }
  }

  /** Ends `rec`; the engine lets go of it. */
  private end(rec: Recording, state: VoiceState, message: string): void {
    if (rec.state === "listening") rec.listened = this.clock.now() - rec.listeningSince;
    rec.state = state;
    rec.level = 0;
    if (state === "done") {
      rec.text = rec.partial;
      rec.message = message || (rec.text ? rec.message : NOTHING_HEARD);
    } else {
      rec.partial = rec.text = "";
      rec.message = message;
    }
    rec.stopTimer();
    rec.stopTimer = nothing;
    this.release(rec.id);
  }

  private release(id: string): void {
    try {
      this.engine.cancel(id);
    } catch {
      // nothing left to release
    }
  }

  private forgetOld(): void {
    const ended = [...this.recordings.values()].filter((r) => r !== this.current && !isActive(r.state));
    for (const rec of ended.slice(0, Math.max(0, ended.length - KEPT))) this.recordings.delete(rec.id);
  }

  private view(rec: Recording): VoiceView {
    const seconds = rec.state === "listening" ? this.clock.now() - rec.listeningSince : rec.listened;
    return { id: rec.id, locale: rec.locale, state: rec.state, level: round(rec.level, 3), partial: rec.partial,
      text: rec.text, message: rec.message, seconds: round(seconds, 1), maxSeconds: this.maxListen };
  }
}

function newRecording(id: string, locale: VoiceLocale): Recording {
  return { id, locale, state: "idle", level: 0, partial: "", text: "", message: "", listeningSince: 0, listened: 0,
    stopTimer: nothing };
}

/** A microphone level from 0 to 1, whatever the engine sent. */
export function clamp(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}
