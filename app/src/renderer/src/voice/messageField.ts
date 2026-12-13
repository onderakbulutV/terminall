// The dashboard's message field as voice input sees it: one handle for as long as the window is open, even
// while the field isn't drawn (Terminall command mode, a terminal tab), since its draft lives in the store.
import { useComposer } from "../store/composer";
import { insertAtCursor, type TextBox } from "./insertAtCursor";
import type { VoiceField } from "./target";

let box: TextBox | null = null;

/** Write to session's text box while it is drawn (its ref callback). */
export function setMessageBox(element: TextBox | null): void {
  box = element;
}

export const messageField: VoiceField<TextBox> = {
  element: () => (box && box.isConnected ? box : null),
  insert: (text) => {
    const composer = useComposer.getState();
    insertAtCursor(messageField.element(), composer.message, text, composer.setMessage);
  },
};
