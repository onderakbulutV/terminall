// What the window shows of voice input: the controller's latest snapshot, the field it last wrote to, the kept
// words whose field is gone, and what the screen reader last heard.
import { create } from "zustand";
import type { VoiceSnapshot } from "./controller";
import type { TextBox } from "./insertAtCursor";
import type { VoiceTarget } from "./target";

export type Target = VoiceTarget<TextBox>;

interface VoiceStore {
  snapshot: VoiceSnapshot<Target>;
  /** The field the last recording was pinned to: where a problem shows too. */
  last: Target | null;
  /** Dictated words kept because their field is gone or now writes to another session. */
  offer: { text: string; target: Target } | null;
  /** What the screen reader last heard: a phase, never every word. */
  said: string;
  /** px the field being dictated into keeps on its right for the bar. */
  room: number;
}

export const useVoice = create<VoiceStore>()(() => ({
  snapshot: { phase: "ready", level: 0, partial: "", message: "", locale: "", mode: "toggle", held: false, target: null, recording: null },
  last: null,
  offer: null,
  said: "",
  room: 0,
}));

/** Tells the screen reader (once per change). */
export function announce(text: string): void {
  if (text !== useVoice.getState().said) useVoice.setState({ said: text });
}
