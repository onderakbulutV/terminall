// The agent sheet's fields as voice input sees them: the request, the New agent text and each agent's message field.
// Each is one handle for as long as the window is open (the microphone and the dictation ring know a field by it);
// its text lives in a store, so words can go in while it isn't drawn, until its owner is gone.
import { insertAtCursor, type TextBox } from "../../voice/insertAtCursor";
import type { VoiceField } from "../../voice/target";
import { useAgents } from "./agentsStore";
import { useRequests } from "./requestsStore";

type Box = { current: TextBox | null };
const shown = (box: Box) => (box.current && box.current.isConnected ? box.current : null);

function field(name: () => string, key: string, box: Box, read: () => string, write: (v: string) => void,
  gone: () => boolean): VoiceField<TextBox> & { box: Box } {
  const self: VoiceField<TextBox> & { box: Box } = {
    box,
    own: () => ({ name: name(), key }),
    element: () => shown(box),
    insert: (text) => insertAtCursor(self.element(), read(), text, write),
    gone,
  };
  return self;
}

let sheetOpen = false;
/** The chat is open (its fields can take words) or closed (their words are offered back). */
export const setSheetOpen = (open: boolean): void => { sheetOpen = open; };

export const requestField = field(() => "General Agent Chat's request", "agent-request", { current: null },
  () => useRequests.getState().request, (v) => useRequests.getState().setRequest(v), () => !sheetOpen);

export const newAgentField = field(() => "the New agent text", "agent-new", { current: null },
  () => useAgents.getState().draft?.text ?? "", (v) => useAgents.getState().update({ text: v }), () => !sheetOpen);

const agentFields = new Map<string, ReturnType<typeof field>>();
let listed = new Set<string>();

/** The agents listed now: a field whose agent was removed takes no more words. */
export const setListedAgents = (ids: string[]): void => { listed = new Set(ids); };

/** An agent's message field (the same handle each time for the same agent). */
export function agentField(id: string, name: () => string): ReturnType<typeof field> {
  let f = agentFields.get(id);
  if (!f) {
    f = field(() => `the message field of ${name()}`, id, { current: null }, () => useAgents.getState().messages[id] ?? "",
      (v) => useAgents.getState().setMessage(id, v), () => !sheetOpen || !listed.has(id));
    agentFields.set(id, f);
  }
  return f;
}
