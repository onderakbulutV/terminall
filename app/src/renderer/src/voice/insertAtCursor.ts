// Dictated words into a shown text box whose text a store holds (a React-controlled field).
import { flushSync } from "react-dom";
import { inSight } from "./inSight";
import { insertText } from "./insertText";

export type TextBox = HTMLInputElement | HTMLTextAreaElement;

/** Puts `text` at `box`'s cursor (at the end of `value` while no box is shown) through `write`, as if typed,
 *  and puts the cursor after it once React has drawn the new text. The box takes the focus back only when
 *  nothing else has it (or a microphone or the dictation bar does). */
export function insertAtCursor(box: TextBox | null, value: string, text: string, write: (value: string) => void): void {
  const end = value.length;
  const r = insertText(value, box?.selectionStart ?? end, box?.selectionEnd ?? end, text);
  flushSync(() => write(r.value));
  if (!box || !box.isConnected) return;
  const at = document.activeElement;
  if (inSight(box) && (!at || at === document.body || at === box || at.closest("[data-voice-control]"))) box.focus();
  box.setSelectionRange(r.cursor, r.cursor);
}
