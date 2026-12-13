// Where the dictation bar and a problem sit, from the field's box and the window's. DOM-free, so it is tested in node.

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface Size {
  width: number;
  height: number;
}
/** The window: its size, and `top`, the bottom of its title bar. */
export interface ViewBox extends Size {
  top?: number;
}

export const EDGE = 12;                // px kept from the window's edges

/** A problem shows just above the field, its right edge with the field's, or below it when there is no room
 *  above (under the title bar); kept inside the window. */
export function problemPlacement(field: Box | null, view: ViewBox, box: Size, gap = 8):
  { left: number; top: number; where: "above" | "below" | "free" } {
  if (!field) return { left: Math.max(EDGE, (view.width - box.width) / 2), top: view.height - EDGE - box.height, where: "free" };
  const roomAbove = field.top - gap - box.height >= (view.top || 0) + EDGE;
  const top = roomAbove ? field.top - gap - box.height : Math.min(field.bottom + gap, view.height - EDGE - box.height);
  const left = Math.min(Math.max(EDGE, field.right - box.width), view.width - EDGE - box.width);
  return { left: Math.max(EDGE, left), top, where: roomAbove ? "above" : "below" };
}
