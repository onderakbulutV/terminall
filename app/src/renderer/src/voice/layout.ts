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

export const BAR_INSET = 6;            // px between the bar and the field's edges
export const EDGE = 12;                // px kept from the window's edges

/** The bar sits inside the field at its right end, as a send button would: centred in a one-line field, at
 *  the bottom of a taller one. The field keeps `room` px on its right for it, so the text never runs under it.
 *  With no field shown, at the bottom centre of the window. */
export function barPlacement(field: Box | null, view: ViewBox, bar: Size, inset = BAR_INSET):
  { left: number; top: number; room: number; where: "inside" | "free" } {
  if (!field) {
    return { left: Math.max(EDGE, (view.width - bar.width) / 2), top: view.height - EDGE - bar.height, room: 0, where: "free" };
  }
  const height = field.bottom - field.top;
  const tall = height >= bar.height * 2 + inset;
  const top = tall ? field.bottom - inset - bar.height : field.top + (height - bar.height) / 2;
  const left = Math.max(field.left + inset, field.right - inset - bar.width);
  return { left, top, room: Math.round(field.right - left + inset), where: "inside" };
}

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
