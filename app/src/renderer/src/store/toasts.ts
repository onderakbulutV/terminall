// The messages shown in the corner. Only the feedback module (feedback/feedback.ts) puts them here.
import { create } from "zustand";
import { SECONDS, sameNotice, type Notice } from "../feedback/notice";

export interface Toast extends Notice {
  id: number;
}

interface ToastStore {
  toasts: Toast[];
  dismiss(id: number): void;
}

const MAX_SHOWN = 4;
let next = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const useToasts = create<ToastStore>()((set) => ({
  toasts: [],
  dismiss: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

/** Shows a notice for its tone's time; the same one already shown stays longer instead of showing twice. */
export function showNotice(notice: Notice): void {
  const shown = useToasts.getState().toasts.find((t) => sameNotice(t, notice));
  const id = shown?.id ?? next++;
  if (!shown) useToasts.setState((s) => ({ toasts: [...s.toasts, { ...notice, id }].slice(-MAX_SHOWN) }));
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => useToasts.getState().dismiss(id), SECONDS[notice.tone] * 1000));
}
