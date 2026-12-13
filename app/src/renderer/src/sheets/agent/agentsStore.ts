import { create } from "zustand";
import type { AgentDraft } from "./agentDraft";
import type { TypeEditing } from "./agentKinds";

/** Your text being read by the supervisor: the id the core gave it (null until handed over), the text, and which
 *  draft it was for (its serial, so a draft started or replaced meanwhile isn't filled in). */
export interface Describing {
  id: string | null;
  text: string;
  draft: number;
}

type Texts = Record<string, string>;
type Flags = Record<string, boolean>;

interface AgentsStore {
  /** What the tab shows: "new", "types" or an agent's id (null: not chosen yet). */
  selected: string | null;
  /** An agent just started, shown before the list has it. */
  pending: string;
  /** The inspector is open (for every agent). */
  inspector: boolean;
  /** The agent being written, and its serial (a new one each time a draft starts afresh). */
  draft: AgentDraft | null;
  draftSerial: number;
  describing: Describing | null;
  creating: boolean;
  /** Each agent's message field, its All messages switch and its activity details. */
  messages: Texts;
  showAll: Flags;
  details: Flags;
  /** The agent type being edited. */
  editing: { key: number; fields: TypeEditing } | null;
  set(change: Partial<Omit<AgentsStore, "set" | "update" | "freshDraft" | "setMessage" | "toggle">>): void;
  /** Changes the draft in place of the old one (it stays the same draft). */
  update(change: Partial<AgentDraft>): void;
  freshDraft(draft: AgentDraft): void;
  setMessage(id: string, text: string): void;
  toggle(which: "showAll" | "details", id: string): void;
}

/** What the Agents tab keeps while the window is open, the chat closed or not. */
export const useAgents = create<AgentsStore>()((set) => ({
  selected: null,
  pending: "",
  inspector: false,
  draft: null,
  draftSerial: 0,
  describing: null,
  creating: false,
  messages: {},
  showAll: {},
  details: {},
  editing: null,
  set: (change) => set(change),
  update: (change) => set((s) => (s.draft ? { draft: { ...s.draft, ...change } } : {})),
  freshDraft: (draft) => set((s) => ({ draft, draftSerial: s.draftSerial + 1 })),
  setMessage: (id, text) => set((s) => ({ messages: { ...s.messages, [id]: text } })),
  toggle: (which, id) => set((s) => ({ [which]: { ...s[which], [id]: !s[which][id] } })),
}));
