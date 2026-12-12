import { create } from "zustand";

/** A view over the dashboard (the Python app's "sheets"): its kind, and what it was opened for. */
export interface OpenSheet {
  kind: string;
  /** Usually the session it is about; views define their own. */
  args: Record<string, unknown>;
}

interface SheetStore {
  sheet: OpenSheet | null;
  open(kind: string, args?: Record<string, unknown>): void;
  close(): void;
}

/** The one view open over the dashboard, if any. */
export const useSheet = create<SheetStore>()((set) => ({
  sheet: null,
  open: (kind, args = {}) => set({ sheet: { kind, args } }),
  close: () => set({ sheet: null }),
}));
