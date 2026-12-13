// The replies view's reply field as voice input sees it, and its drafts: unsent text is kept per session until the
// window closes. One handle per session, so the microphone and the dictation ring know the field by it.
import { create } from "zustand";
import { insertAtCursor, type TextBox } from "../../voice/insertAtCursor";
import type { VoiceField } from "../../voice/target";

interface ReplyDrafts {
  drafts: Record<string, string>;
  setDraft(sid: string, text: string): void;
}

export const useReplyDrafts = create<ReplyDrafts>()((set) => ({
  drafts: {},
  setDraft: (sid, text) => set((s) => ({ drafts: { ...s.drafts, [sid]: text } })),
}));

type Box = { current: TextBox | null };
export type ReplyField = VoiceField<TextBox> & { box: Box };

let openFor: string | null = null;
/** The session whose replies view is open (null: none): only its field takes words. */
export const setRepliesOpen = (sid: string | null): void => { openFor = sid; };

const fields = new Map<string, ReplyField>();

/** Session `sid`'s reply field (the same handle each time). */
export function replyField(sid: string, name: () => string): ReplyField {
  let field = fields.get(sid);
  if (!field) {
    const box: Box = { current: null };
    const self: ReplyField = {
      box,
      own: () => ({ name: `the reply to ${name()}`, key: `reply:${sid}` }),
      element: () => (box.current && box.current.isConnected ? box.current : null),
      insert: (text) => insertAtCursor(self.element(), useReplyDrafts.getState().drafts[sid] ?? "", text,
        (value) => useReplyDrafts.getState().setDraft(sid, value)),
      gone: () => openFor !== sid,
    };
    field = self;
    fields.set(sid, field);
  }
  return field;
}
