// Voice input as the window uses it: the calls, and what each returns.

export type VoiceLocale = "en-US" | "tr-TR";

export type VoiceState = "idle" | "listening" | "transcribing" | "done" | "cancelled" | "error" | "denied" | "unavailable";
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

export const VoiceChannel = {
  start: "voice:start",
  state: "voice:state",
  stop: "voice:stop",
  cancel: "voice:cancel",
  options: "voice:options",
} as const;

export interface VoiceApi {
  /** Starts listening in `locale` (none: the saved language). */
  start(locale?: string): Promise<VoiceReply>;
  state(id: string): Promise<VoiceReply>;
  stop(id: string): Promise<VoiceReply>;
  cancel(id: string): Promise<VoiceReply>;
  options(): Promise<{ locales: { id: VoiceLocale; label: string }[]; modes: ("toggle" | "push")[] }>;
}
