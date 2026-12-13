// The tab being dragged, if any: the tab strip drags tabs, the middle and the side panel show where they can go.
import type { DragEvent } from "react";
import { create } from "zustand";

/** What a dragged tab carries, so only tabs land where tabs go. */
export const TAB_DRAG_TYPE = "application/x-terminall-tab";

export const useTabDrag = create<{ dragging: string | null; set(id: string | null): void }>()((set) => ({
  dragging: null,
  set: (dragging) => set({ dragging }),
}));

/** What follows the pointer while a tab is dragged: a small card with the tab's icon and name, as the tab looks
 *  when shown, instead of the browser's see-through snapshot of the strip. */
export function setTabDragImage(e: { dataTransfer: DataTransfer }, tab: HTMLElement, label: string): void {
  const card = document.createElement("div");
  card.className = "tab-drag-card";
  const icon = tab.querySelector("svg")?.cloneNode(true);
  if (icon) card.append(icon);
  const name = document.createElement("span");
  name.textContent = label;
  card.append(name);
  document.body.append(card);
  e.dataTransfer.setDragImage(card, 16, 16);
  setTimeout(() => card.remove(), 0);                       // the browser took its picture
}

/** What makes a pane's header a handle for its tab, as the tab along the top is: drag it to the side panel, or from
 *  the side panel back to the middle. */
export function tabDragSource(tabId: string, label: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("button")) { e.preventDefault(); return; }     // its buttons stay buttons
      e.dataTransfer.setData(TAB_DRAG_TYPE, tabId);
      e.dataTransfer.effectAllowed = "move";
      setTabDragImage(e, e.currentTarget, label);
      useTabDrag.getState().set(tabId);
    },
    onDragEnd: () => useTabDrag.getState().set(null),
  };
}
