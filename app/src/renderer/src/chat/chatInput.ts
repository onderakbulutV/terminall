// A chat's message field: its text, kept per chat while the window is open, and its handle for voice input (gone with
// its chat).
import { create } from "zustand";
import { insertAtCursor, type TextBox } from "../voice/insertAtCursor";
import type { VoiceField } from "../voice/target";
import { useChats } from "../store/chats";

interface DraftStore {
  drafts: Record<string, string>;
  set(id: string, text: string): void;
}

export const useChatDrafts = create<DraftStore>()((set) => ({
  drafts: {},
  set: (id, text) => set((s) => ({ drafts: { ...s.drafts, [id]: text } })),
}));

type Box = { current: TextBox | null };
const fields = new Map<string, VoiceField<TextBox> & { box: Box }>();

/** A chat's message field for voice input (the same handle each time for the same chat). */
export function chatField(id: string, name: () => string): VoiceField<TextBox> & { box: Box } {
  let f = fields.get(id);
  if (!f) {
    const box: Box = { current: null };
    const read = () => useChatDrafts.getState().drafts[id] ?? "";
    const write = (v: string) => useChatDrafts.getState().set(id, v);
    const self: VoiceField<TextBox> & { box: Box } = {
      box,
      own: () => ({ name: `the message field of ${name()}`, key: `chat-${id}` }),
      element: () => (box.current && box.current.isConnected ? box.current : null),
      insert: (text) => insertAtCursor(self.element(), read(), text, write),
      gone: () => useChats.getState().chats[id]?.status === "ended",
    };
    f = self;
    fields.set(id, f);
  }
  return f;
}
