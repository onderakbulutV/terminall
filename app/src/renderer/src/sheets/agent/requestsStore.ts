import { create } from "zustand";
import type { ChainTab } from "./chains";
import type { PendingDraft } from "./requestRules";

export type AgentTab = "requests" | "agents";

type Flags = Record<string, boolean>;
const flag = (flags: Flags, id: string, on: boolean): Flags => {
  const next = { ...flags };
  if (on) next[id] = true;
  else delete next[id];
  return next;
};

interface RequestsStore {
  /** The tab shown: kept between openings of the chat. */
  tab: AgentTab;
  /** The chains shown: Ongoing each time the chat opens. */
  chainTab: ChainTab;
  /** Chains you opened (all closed each time the chat opens). */
  expanded: Flags;
  /** Agents' steps whose "Review and edit" you opened. */
  opened: Flags;
  /** Cards whose new session is being saved: their approvals wait. */
  retargeting: Flags;
  /** The request being written, and the one being drafted. */
  request: string;
  pending: PendingDraft | null;
  setTab(tab: AgentTab): void;
  setChainTab(tab: ChainTab): void;
  setExpanded(id: string, open: boolean): void;
  setOpened(id: string, open: boolean): void;
  setRetargeting(id: string, on: boolean): void;
  setRequest(text: string): void;
  setPending(pending: PendingDraft | null): void;
  /** What belongs to one opening of the chat goes (the tab and the request you were writing stay). */
  opening(): void;
}

/** What the Requests tab keeps while the window is open, across redraws and openings of the chat. */
export const useRequests = create<RequestsStore>()((set) => ({
  tab: "requests",
  chainTab: "ongoing",
  expanded: {},
  opened: {},
  retargeting: {},
  request: "",
  pending: null,
  setTab: (tab) => set({ tab }),
  setChainTab: (chainTab) => set({ chainTab }),
  setExpanded: (id, open) => set((s) => ({ expanded: flag(s.expanded, id, open) })),
  setOpened: (id, open) => set((s) => ({ opened: flag(s.opened, id, open) })),
  setRetargeting: (id, on) => set((s) => ({ retargeting: flag(s.retargeting, id, on) })),
  setRequest: (request) => set({ request }),
  setPending: (pending) => set({ pending }),
  opening: () => set({ chainTab: "ongoing", expanded: {}, pending: null, retargeting: {} }),
}));
