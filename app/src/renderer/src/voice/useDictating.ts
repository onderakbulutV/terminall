import type { CSSProperties } from "react";
import type { TextBox } from "./insertAtCursor";
import { isRunning } from "./phases";
import { useVoice } from "./store";
import type { VoiceField } from "./target";

/** For a field's text box while it is being dictated into: `on`, and the accent ring. No field: never on. */
export function useDictating(field: VoiceField<TextBox> | undefined): { on: boolean; className: string; style: CSSProperties | undefined } {
  const on = useVoice((s) => Boolean(field) && isRunning(s.snapshot.phase) && s.snapshot.target?.node === field);
  return { on, className: on ? "dictating" : "", style: undefined };
}
