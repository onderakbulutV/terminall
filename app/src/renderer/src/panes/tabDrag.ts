// The tab being dragged, if any: the tab strip drags tabs, the middle and the side panel show where they can go.
import { create } from "zustand";

/** What a dragged tab carries, so only tabs land where tabs go. */
export const TAB_DRAG_TYPE = "application/x-terminall-tab";

export const useTabDrag = create<{ dragging: string | null; set(id: string | null): void }>()((set) => ({
  dragging: null,
  set: (dragging) => set({ dragging }),
}));
