// The fields that have a microphone now, so ⌃⇧V can find the one with the cursor.
import type { VoiceField } from "./target";
import type { TextBox } from "./insertAtCursor";

const shown = new Set<VoiceField<TextBox>>();

/** A field's microphone is on screen (returns the call that takes it off). */
export function showField(field: VoiceField<TextBox>): () => void {
  shown.add(field);
  return () => shown.delete(field);
}

/** The field with a microphone whose text box has the cursor, if any. */
export function focusedField(): VoiceField<TextBox> | null {
  const at = document.activeElement;
  for (const field of shown) if (at && field.element() === at) return field;
  return null;
}
