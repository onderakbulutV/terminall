import { create } from "zustand";

type Flags = Record<string, boolean>;
const flag = (flags: Flags, id: string, on: boolean): Flags => {
  const next = { ...flags };
  if (on) next[id] = true;
  else delete next[id];
  return next;
};

interface CardUi {
  /** Agents' steps whose Details you opened. */
  opened: Flags;
  /** Steps whose new session is being saved: their approvals wait. */
  retargeting: Flags;
  setOpened(id: string, open: boolean): void;
  setRetargeting(id: string, on: boolean): void;
  /** What belongs to one opening of Agents goes. */
  opening(): void;
}

/** What agents' step cards keep while the window is open, across redraws. */
export const useCardUi = create<CardUi>()((set) => ({
  opened: {},
  retargeting: {},
  setOpened: (id, open) => set((s) => ({ opened: flag(s.opened, id, open) })),
  setRetargeting: (id, on) => set((s) => ({ retargeting: flag(s.retargeting, id, on) })),
  opening: () => set({ retargeting: {} }),
}));
