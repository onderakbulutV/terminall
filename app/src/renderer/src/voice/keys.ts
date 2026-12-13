// The ⌃⇧V key in its two modes (press to start and stop, hold to talk), and Esc while a recording runs.
import type { VoiceMode } from "@shared/settings";
import { isRunning } from "./phases";

/** The parts of a keyboard event the rules read (a DOM KeyboardEvent has them all). */
export interface KeyLike {
  code?: string;
  key?: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export type VoiceAction = "start" | "stop" | "cancel" | null;

/** ⌃⇧V, by the key's place (the letter Control and Shift give varies). */
export const isVoiceKey = (e: KeyLike): boolean =>
  e.code === "KeyV" && Boolean(e.ctrlKey && e.shiftKey) && !e.metaKey && !e.altKey;

/** An input method is composing: its keys are its own. */
export const composing = (e: KeyLike): boolean => Boolean(e.isComposing || e.keyCode === 229);

const releases = (e: KeyLike): boolean => e.code === "KeyV" || e.key === "Control" || e.key === "Shift";

/** What a key event does to voice input. `held`: in hold-to-talk mode, the key that started the recording is
 *  still down. `consume`: the event is voice input's own (the caller stops it there). */
export function voiceKey(type: "keydown" | "keyup", e: KeyLike, s: { mode: VoiceMode; phase: string; held: boolean }):
  { action: VoiceAction; consume: boolean } {
  const none = { action: null, consume: false };
  if (composing(e)) return none;
  const running = isRunning(s.phase);
  if (type === "keydown") {
    if (e.key === "Escape") return running ? { action: "cancel", consume: true } : none;
    if (isVoiceKey(e)) {
      if (e.repeat) return { action: null, consume: true };          // held down: macOS would repeat it into the field
      if (!running) return { action: "start", consume: true };
      if (s.mode === "toggle" && s.phase !== "transcribing") return { action: "stop", consume: true };
      return { action: null, consume: true };
    }
    // a key pressed while holding to talk, with Control or Shift already let go: the release was missed
    if (s.mode === "push" && s.held && running && !(e.ctrlKey && e.shiftKey)) return { action: "stop", consume: false };
    return none;
  }
  if (s.mode === "push" && s.held && running && releases(e)) return { action: "stop", consume: true };
  return none;
}
