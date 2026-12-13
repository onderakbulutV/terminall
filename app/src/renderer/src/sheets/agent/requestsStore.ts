import { create } from "zustand";
import type { PendingDraft } from "./requestRules";

type Flags = Record<string, boolean>;
const flag = (flags: Flags, id: string, on: boolean): Flags => {
  const next = { ...flags };
  if (on) next[id] = true;
  else delete next[id];
  return next;
};

interface RequestsStore {
  /** The chain or card chosen in the sidebar: shown (and opened) in the chat; "" for none. */
  focus: string;
  /** Chains you opened, here or in the sidebar (they stay open between openings of the chat). */
  expanded: Flags;
  /** Agents' steps whose "Review and edit" you opened. */
  opened: Flags;
  /** Cards whose new session is being saved: their approvals wait. */
  retargeting: Flags;
  /** The request being written, and the one being drafted. */
  request: string;
  pending: PendingDraft | null;
  setFocus(id: string): void;
  setExpanded(id: string, open: boolean): void;
  setOpened(id: string, open: boolean): void;
  setRetargeting(id: string, on: boolean): void;
  setRequest(text: string): void;
  setPending(pending: PendingDraft | null): void;
  /** What belongs to one opening of the chat goes (the request you were writing stays). */
  opening(): void;
}

/** What the Requests tab keeps while the window is open, across redraws and openings of the chat. */
export const useRequests = create<RequestsStore>()((set) => ({
  focus: "",
  expanded: {},
  opened: {},
  retargeting: {},
  request: "",
  pending: null,
  setFocus: (focus) => set({ focus }),
  setExpanded: (id, open) => set((s) => ({ expanded: flag(s.expanded, id, open) })),
  setOpened: (id, open) => set((s) => ({ opened: flag(s.opened, id, open) })),
  setRetargeting: (id, on) => set((s) => ({ retargeting: flag(s.retargeting, id, on) })),
  setRequest: (request) => set({ request }),
  setPending: (pending) => set({ pending }),
  opening: () => set({ pending: null, retargeting: {} }),
}));
