// Where a menu opens (DOM-free, tested in node): next to the button or row that opened it, or at the pointer for a
// right click; turned to open upward or leftward when there isn't room, and always kept inside the window.

export interface Box { left: number; top: number; right: number; bottom: number }
export interface MenuSpot {
  /** The element the menu belongs to (its button, or the row it opened from), for a menu that isn't at the pointer. */
  anchor?: Box;
  /** The pointer, for a right click. */
  at?: { x: number; y: number };
  /** Above the anchor (a field at the bottom of the window). */
  up?: boolean;
  /** Under the anchor's left or right edge; without it, at the right of the row that holds it, just below its top. */
  align?: "left" | "right";
}

const EDGE = 8;     // the least room kept between a menu and the window's edge
const GAP = 4;      // between a menu and its anchor
const PAD = 5;      // from a menu's edge to its first item

/** The menu's top-left corner, for a menu `width` × `height` in a window `view` wide and high. */
export function menuPlace(spot: MenuSpot, width: number, height: number, view: { width: number; height: number }): { left: number; top: number } {
  let left: number, top: number;
  if (spot.at) {
    left = spot.at.x + width > view.width - EDGE ? spot.at.x - width : spot.at.x;
    top = spot.at.y + height > view.height - EDGE ? spot.at.y - height : spot.at.y;
  } else {
    const a = spot.anchor ?? { left: EDGE, top: EDGE, right: EDGE, bottom: EDGE };
    const below = spot.align ? a.bottom + GAP : a.top + 32;
    const above = a.top - height - GAP;
    left = spot.align === "left" ? a.left : a.right - width - (spot.align ? 0 : GAP);
    if (spot.up) top = above < EDGE ? below : above;
    else top = below + height > view.height - EDGE && above >= EDGE ? above : below;
  }
  return {
    left: Math.max(EDGE, Math.min(left, view.width - width - EDGE)),
    top: Math.max(EDGE, Math.min(top, view.height - height - EDGE)),
  };
}

/** A submenu's top-left corner: beside its row, its first item level with the row, on the left when there's no room on
 *  the right. */
export function submenuPlace(row: Box, width: number, height: number, view: { width: number; height: number }): { left: number; top: number } {
  const right = row.right + width <= view.width - EDGE;
  return {
    left: Math.max(EDGE, right ? row.right : row.left - width),
    top: Math.max(EDGE, Math.min(row.top - PAD, view.height - height - EDGE)),
  };
}
