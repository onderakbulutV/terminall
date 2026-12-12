// Two-step sending from the dashboard's message field, as in the Python app: the first Enter types the text
// into the session's input box (as a paste, so it isn't submitted), the second Enter, on an empty field, submits
// it. The user sees the text in the session before it goes. DOM-free, so it is tested in node.

export interface SendTarget {
  sid: string;
  name: string;
  /** The app's terminal the session runs in; null when it runs elsewhere. */
  terminal: string | null;
  live: boolean;
}

export type SendStep =
  | { kind: "type"; terminal: string; data: string; note: string }
  | { kind: "submit"; terminal: string; data: string; note: string }
  | { kind: "refuse"; note: string };

/** Text wrapped as a bracketed paste: the program reads it as pasted, and a line break in it doesn't submit. */
export const asPaste = (text: string) => `\x1b[200~${text}\x1b[201~`;

/**
 * What Enter in the message field does. `text`: the field; `staged`: the session whose input box got the last
 * typed text and still waits for the second Enter (null: none).
 */
export function nextSend(text: string, target: SendTarget | null, staged: string | null): SendStep {
  if (!target) return { kind: "refuse", note: "Select a session first." };
  if (!target.live) return { kind: "refuse", note: `${target.name} is closed.` };
  if (!target.terminal) {
    return { kind: "refuse", note: `${target.name} runs outside terminALL, so nothing can be typed into it from here.` };
  }
  if (text.trim()) {
    return { kind: "type", terminal: target.terminal, data: asPaste(text),
      note: `Typed into ${target.name}. Press Enter on the empty field to send it.` };
  }
  if (staged === target.sid) return { kind: "submit", terminal: target.terminal, data: "\r", note: `Sent to ${target.name}.` };
  return { kind: "refuse", note: "Write a message first." };
}
