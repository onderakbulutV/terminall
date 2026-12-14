/** How wide the sidebar, the middle and the side panel are drawn, from the widths chosen by dragging their dividers
 *  and the room the window gives them. No DOM: the panes measure the room and draw what this returns. */

export interface Bounds {
  min: number;
  max: number;
  initial: number;
}

/** The sidebar (the panel beside the activity bar). */
export const SIDEBAR: Bounds = { min: 220, max: 480, initial: 288 };
/** The side panel on the right. */
export const SIDE: Bounds = { min: 320, max: Infinity, initial: 520 };
/** The room the middle keeps while the dividers are dragged. */
export const MIDDLE_MIN = 360;

export interface Widths {
  /** The sidebar's width, or 0 while it is hidden. */
  sidebar: number;
  /** The side panel's width, or 0 while it is hidden. */
  side: number;
}

export function clamp(width: number, bounds: Pick<Bounds, "min" | "max">): number {
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

/** A width kept between launches, or the initial one when it isn't a usable number. */
export function savedWidth(raw: unknown, bounds: Bounds): number {
  return typeof raw === "number" && Number.isFinite(raw) ? clamp(raw, bounds) : bounds.initial;
}

/** The widths drawn in a row `room` px wide (the sidebar, the middle and the side panel together), for the widths
 *  chosen (0 for a pane that is hidden). When the window is too narrow for all of them, the side panel gives up room
 *  first and then the sidebar, each down to its smallest width, so the middle keeps its room for as long as it can.
 *  The chosen widths aren't changed: a wider window shows them again. */
export function fitWidths(room: number, chosen: Widths): Widths {
  let sidebar = chosen.sidebar > 0 ? clamp(chosen.sidebar, SIDEBAR) : 0;
  let side = chosen.side > 0 ? clamp(chosen.side, SIDE) : 0;
  let over = sidebar + side + MIDDLE_MIN - room;
  if (over > 0 && side > 0) {
    const give = Math.min(over, side - SIDE.min);
    side -= give;
    over -= give;
  }
  if (over > 0 && sidebar > 0) sidebar -= Math.min(over, sidebar - SIDEBAR.min);
  return { sidebar, side };
}

/** How far a divider can be dragged: the pane's own bounds, leaving the middle its room beside the other pane. */
export function dragBounds(pane: "sidebar" | "side", room: number, shown: Widths): Pick<Bounds, "min" | "max"> {
  const own = pane === "sidebar" ? SIDEBAR : SIDE;
  const other = pane === "sidebar" ? shown.side : shown.sidebar;
  return { min: own.min, max: Math.max(own.min, Math.min(own.max, room - MIDDLE_MIN - other)) };
}

/** The keys that move a focused divider, and by how much: the arrows step, Shift moves further, Home and End go to
 *  the smallest and the largest width. `grows` is the arrow that makes the pane wider. */
export function keyedWidth(key: string, shift: boolean, width: number, bounds: Pick<Bounds, "min" | "max">,
  grows: "ArrowLeft" | "ArrowRight"): number | null {
  const step = shift ? 64 : 16;
  if (key === "Home") return bounds.min;
  if (key === "End") return Number.isFinite(bounds.max) ? bounds.max : null;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  return clamp(width + (key === grows ? step : -step), bounds);
}
