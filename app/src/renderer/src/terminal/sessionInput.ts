// The message field under a terminal that runs Claude Code or Codex: its text, kept per terminal while the window is
// open, and its handle for voice input (gone with its terminal).
import { create } from "zustand";
import { insertAtCursor, type TextBox } from "../voice/insertAtCursor";
import type { VoiceField } from "../voice/target";
import { terminals } from "./sessions";

interface DraftStore {
  drafts: Record<string, string>;
  set(id: string, text: string): void;
}

/** What is written in each terminal's message field, not yet sent. */
export const useTerminalDrafts = create<DraftStore>()((set) => ({
  drafts: {},
  set: (id, text) => set((s) => ({ drafts: { ...s.drafts, [id]: text } })),
}));

type Box = { current: TextBox | null };
const fields = new Map<string, VoiceField<TextBox> & { box: Box }>();

/** A terminal's message field for voice input (the same handle each time for the same terminal). */
export function terminalField(id: string, name: () => string): VoiceField<TextBox> & { box: Box } {
  let f = fields.get(id);
  if (!f) {
    const box: Box = { current: null };
    const read = () => useTerminalDrafts.getState().drafts[id] ?? "";
    const write = (v: string) => useTerminalDrafts.getState().set(id, v);
    const self: VoiceField<TextBox> & { box: Box } = {
      box,
      own: () => ({ name: `the message field of ${name()}`, key: `terminal-${id}` }),
      element: () => (box.current && box.current.isConnected ? box.current : null),
      insert: (text) => insertAtCursor(self.element(), read(), text, write),
      gone: () => !terminals.get(id),
    };
    f = self;
    fields.set(id, f);
  }
  return f;
}
