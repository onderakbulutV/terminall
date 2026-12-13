import type { CSSProperties } from "react";
import type { TextBox } from "./insertAtCursor";
import { isRunning } from "./phases";
import { useVoice } from "./store";
import type { VoiceField } from "./target";

/** For a field's text box while it is being dictated into: the accent ring, and room on its right for the bar. */
export function useDictating(field: VoiceField<TextBox>): { className: string; style: CSSProperties | undefined } {
  const on = useVoice((s) => isRunning(s.snapshot.phase) && s.snapshot.target?.node === field);
  const room = useVoice((s) => s.room);
  return on ? { className: "dictating", style: room ? { paddingRight: room } : undefined } : { className: "", style: undefined };
}
