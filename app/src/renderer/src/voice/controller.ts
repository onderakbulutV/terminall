// The recording controller: one recording at a time through the main process (start, state, stop, cancel),
// the ⌃⇧V key, and the finished words handed to whoever pinned the recording. DOM-free, so it is tested in node.
//
// The text is only ever handed back for a field, for the user to edit and send: nothing here sends, types or
// drafts. A recording belongs to the target pinned when it started (the field whose microphone was clicked, or
// the one with the cursor for ⌃⇧V).
import type { VoiceMode } from "@shared/settings";
import type { VoiceApi, VoiceReply } from "@shared/voice";
import { voiceKey, type KeyLike } from "./keys";
import { isProblem, NOTHING_HEARD, START_FAILED, type VoicePhase } from "./phases";

export const POLL_MS = 150;            // ms between two questions about a running recording (the level the bar shows)

/** The calls the controller makes (window.terminall.voice has them). */
export type VoiceCalls = Pick<VoiceApi, "start" | "state" | "stop" | "cancel">;

export interface VoiceSnapshot<T> {
  phase: VoicePhase;
  level: number;
  partial: string;
  message: string;
  locale: string;
  mode: VoiceMode;
  /** Hold to talk: the key that started the recording is still down. */
  held: boolean;
  target: T | null;
  recording: string | null;
}

export interface VoiceOptions<F, T> {
  api: VoiceCalls | (() => VoiceCalls);
  /** The settings when a recording starts. */
  locale?: () => string;
  mode?: () => VoiceMode;
  /** The recording's target, taken when it starts (`field`: the one whose microphone was clicked; none for ⌃⇧V). */
  pin?: (field?: F) => T;
  onChange?: (snapshot: VoiceSnapshot<T>) => void;
  /** The finished words, once per recording. */
  onText?: (text: string, target: T) => void;
  /** The pause between polls (tests pass their own clock). */
  wait?: (ms: number) => Promise<void>;
  pollMs?: number;
}

export interface VoiceController<F, T> {
  snapshot(): VoiceSnapshot<T>;
  start(field?: F): Promise<boolean>;
  stop(): Promise<void>;
  cancel(): boolean;
  running(): boolean;
  /** A keydown or keyup; true when the event is voice input's (the caller stops it there). */
  key(type: "keydown" | "keyup", e: KeyLike): boolean;
  /** The window lost the focus or was hidden: a key release may never come, so a recording is dropped. */
  blur(): boolean;
  /** A field's microphone was clicked: start dictating into `field`, or stop (in either mode). */
  click(field?: F): Promise<unknown> | null;
  /** Forgets a problem or a note once it has been read. */
  dismiss(): void;
}

interface Recording<T> {
  id: string | null;       // null until start answers
  locale: string;
  mode: VoiceMode;
  target: T | null;
  stopWanted: boolean;     // let go before start answered
  stopped: boolean;
}

type Shown = Pick<VoiceSnapshot<unknown>, "phase" | "level" | "partial" | "message" | "locale">;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createVoice<F = unknown, T = unknown>(opts: VoiceOptions<F, T>): VoiceController<F, T> {
  const bridge = () => (typeof opts.api === "function" ? opts.api() : opts.api);
  const wait = opts.wait ?? sleep;
  const pollMs = opts.pollMs ?? POLL_MS;
  const onChange = opts.onChange ?? (() => {});
  const onText = opts.onText ?? (() => {});
  const locale = opts.locale ?? (() => "en-US");
  const mode = opts.mode ?? (() => "toggle" as VoiceMode);
  const pin = opts.pin ?? (() => null as T);

  let cur: Recording<T> | null = null;
  let held = false;
  let shown: Shown = { phase: "ready", level: 0, partial: "", message: "", locale: "" };

  const snapshot = (): VoiceSnapshot<T> =>
    ({ ...shown, mode: cur ? cur.mode : mode(), held, target: cur ? cur.target : null, recording: cur ? cur.id : null });
  const show = (change: Partial<Shown>) => {
    shown = { ...shown, ...change };
    onChange(snapshot());
  };
  const end = () => {
    cur = null;
    held = false;
  };
  const quiet = (call: () => Promise<unknown>) => {
    try {
      call().catch(() => {});
    } catch {
      /* the bridge is gone: nothing to release */
    }
  };

  async function start(field?: F): Promise<boolean> {
    if (cur) return false;
    const rec: Recording<T> = { id: null, locale: locale(), mode: mode(), target: null, stopWanted: false, stopped: false };
    cur = rec;
    rec.target = pin(field);
    show({ phase: "starting", level: 0, partial: "", message: "", locale: rec.locale });
    let r: VoiceReply | null;
    try {
      r = await bridge().start(rec.locale);
    } catch {
      r = { error: START_FAILED };
    }
    if (cur !== rec) {                                  // cancelled while it was starting: let its microphone go
      if (r && !("error" in r) && r.id) quiet(() => bridge().cancel(r.id));
      return false;
    }
    if (!r || "error" in r || !r.id) {
      end();
      show({ phase: "error", level: 0, partial: "", message: (r && "error" in r && r.error) || START_FAILED });
      return false;
    }
    rec.id = r.id;
    apply(rec, r);
    if (cur === rec && rec.stopWanted) await stop();    // let go before the bridge answered
    if (cur === rec) void poll(rec);
    return true;
  }

  async function poll(rec: Recording<T>): Promise<void> {
    while (cur === rec) {
      await wait(pollMs);
      if (cur !== rec) return;
      let r: VoiceReply;
      try {
        r = await bridge().state(rec.id!);
      } catch {
        continue;                                       // a lost answer: ask again
      }
      apply(rec, r);
    }
  }

  async function stop(): Promise<void> {
    const rec = cur;
    held = false;
    if (!rec) return;
    if (!rec.id) {
      rec.stopWanted = true;
      return;
    }
    if (rec.stopped) return;
    rec.stopped = true;
    show({ phase: "transcribing", level: 0 });
    let r: VoiceReply;
    try {
      r = await bridge().stop(rec.id);
    } catch {
      return;                                           // the next poll says how it went
    }
    apply(rec, r);
  }

  function cancel(): boolean {
    const rec = cur;
    end();
    if (!rec) return false;
    if (rec.id) quiet(() => bridge().cancel(rec.id!));
    show({ phase: "ready", level: 0, partial: "", message: "" });
    return true;
  }

  /** A state from the main process, applied only to the recording it is about. */
  function apply(rec: Recording<T>, r: VoiceReply | null | undefined): void {
    if (cur !== rec || !r) return;
    if ("error" in r) {                                 // the main process no longer knows it
      end();
      show({ phase: "error", level: 0, partial: "", message: r.error });
      return;
    }
    if (r.id !== rec.id) return;
    const state = r.state;
    if (state === "idle") show({ phase: rec.stopped ? "transcribing" : "starting" });
    else if (state === "listening") {
      if (!rec.stopped) show({ phase: "listening", level: Number(r.level) || 0, partial: r.partial || "" });
    } else if (state === "transcribing") {
      rec.stopped = true;                               // also when it stopped by itself after the longest wait
      show({ phase: "transcribing", level: 0, partial: r.partial || "", message: r.message || "" });
    } else if (state === "done") {
      end();
      const text = String(r.text || "").trim();
      show({ phase: "ready", level: 0, partial: "", message: text ? r.message || "" : r.message || NOTHING_HEARD });
      if (text) onText(text, rec.target as T);
    } else if (state === "cancelled") {
      end();
      show({ phase: "ready", level: 0, partial: "", message: "" });
    } else if (isProblem(state)) {
      end();
      show({ phase: state, level: 0, partial: "", message: r.message || START_FAILED });
    }
  }

  return {
    snapshot,
    start,
    stop,
    cancel,
    running: () => cur !== null,
    key(type, e) {
      const k = voiceKey(type, e, { mode: cur ? cur.mode : mode(), phase: shown.phase, held });
      if (k.action === "start") {
        held = mode() === "push";                       // before start(), so its first redraw knows
        void start();
      } else if (k.action === "stop") void stop();
      else if (k.action === "cancel") cancel();
      return k.consume;
    },
    blur: () => cancel(),
    click(field) {
      if (!cur) return start(field);
      if (!cur.stopped) return stop();
      return null;
    },
    dismiss() {
      if (!cur && (shown.message || isProblem(shown.phase))) show({ phase: "ready", message: "" });
    },
  };
}
