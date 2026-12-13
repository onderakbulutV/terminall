// The replies view's reply field (the Python window's reply composer): the same two steps as the dashboard's message
// field, always to the session whose replies are shown, whichever row is selected. DOM-free, so it is tested in node.
import type { ReplyTarget } from "@shared/queries";
import { nextSend, type SendStep } from "../../dashboard/sendFlow";

export const NOT_LISTED = "This session is no longer listed — nothing was sent.";

/** The text as it is typed: one line, its line breaks made spaces. */
export const oneLineReply = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ");

/** What sending from the reply field does. `typedFor`: the session whose input box waits for the second Enter. */
export function nextReply(text: string, target: ReplyTarget | null, typedFor: string | null): SendStep {
  if (!target) return { kind: "refuse", note: NOT_LISTED };
  if (!text.trim() && typedFor !== target.sid && target.live && target.terminal) return { kind: "refuse", note: "Write a reply first." };
  return nextSend(oneLineReply(text), target, typedFor);
}

/** The send button's label: Submit while this session's typed text waits and the field is empty. */
export const replyAction = (text: string, sid: string, typedFor: string | null): string =>
  typedFor === sid && !text.trim() ? "Submit" : "Type into session";

/** The Info section: where the reply goes and how it is sent. */
export function replyInfo(name: string): string[] {
  return [
    `Sends to ${name}, the session whose replies are shown here, whichever row is selected on the dashboard.`,
    "Two steps, as in the message field: the text is typed into the session's input box, then sending again with an "
      + "empty field submits it.",
    "Line breaks become spaces: the text is typed as one line.",
    "Only a session running in one of terminALL's terminals can be written to from here.",
    "Esc closes this view without sending anything. Unsent text is kept for this session until the window closes.",
  ];
}
