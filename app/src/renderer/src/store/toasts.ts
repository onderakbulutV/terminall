import { create } from "zustand";

export type Severity = "information" | "warning" | "error";

export interface Toast {
  id: number;
  message: string;
  severity: Severity;
}

interface ToastStore {
  toasts: Toast[];
  dismiss(id: number): void;
}

const MAX_SHOWN = 4;
let next = 1;

export const useToasts = create<ToastStore>()((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Shows a short message in the corner for `seconds` (the newest few at once). */
export function notify(message: string, severity: Severity = "information", seconds = 4): void {
  const id = next++;
  useToasts.setState((s) => ({ toasts: [...s.toasts, { id, message, severity }].slice(-MAX_SHOWN) }));
  setTimeout(() => useToasts.getState().dismiss(id), seconds * 1000);
}
