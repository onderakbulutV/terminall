import { create } from "zustand";

/** A change the window made on GitHub (a merge): the Git panel's lists read GitHub again at once when it moves. */
export const useGitRound = create<{ round: number; bump(): void }>()((set) => ({
  round: 0,
  bump: () => set((s) => ({ round: s.round + 1 })),
}));
