// Layout operations for the editor, without any DOM: a layout is a list of panels {id, x, y, w, h} in
// grid cells, and every function returns a new layout (or null when the change isn't possible), so
// the editor can preview a change before making it. Tested with node (tests/js/layout.test.mjs).

export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const copy = (layout) => layout.map((p) => ({ ...p }));
const rect = ({ x, y, w, h }) => ({ x, y, w, h });

/** True when every panel is inside the grid, at least the minimum size, and none overlap. */
export function valid(layout, grid) {
  return layout.every((p, i) =>
    p.x >= 0 && p.y >= 0 && p.w >= grid.minWidth && p.h >= grid.minHeight
    && p.x + p.w <= grid.columns && p.y + p.h <= grid.rows
    && layout.every((q, j) => j === i || !overlaps(p, q)));
}

/** Moves a panel to a new spot of the same size; null when the spot is taken or outside the grid. */
export function move(layout, id, x, y, grid) {
  const next = copy(layout);
  Object.assign(next.find((p) => p.id === id), { x, y });
  return valid(next, grid) ? next : null;
}

/** Two panels trade places, each taking the other's size. */
export function swap(layout, a, b) {
  const next = copy(layout);
  const pa = next.find((p) => p.id === a);
  const pb = next.find((p) => p.id === b);
  const ra = rect(pa);
  Object.assign(pa, rect(pb));
  Object.assign(pb, ra);
  return next;
}

/** Splits `target`'s area in two and puts `id` in the half on `side` (top, bottom, left, right). The
 *  space `id` leaves is given to a neighbour that lines up with it exactly. Null when the target is
 *  too small to split. */
export function split(layout, id, target, side, grid) {
  const next = copy(layout);
  const d = next.find((p) => p.id === id);
  const t = next.find((p) => p.id === target);
  const vertical = side === "top" || side === "bottom";
  if (vertical ? t.h < 2 * grid.minHeight : t.w < 2 * grid.minWidth) return null;
  const hole = rect(d);
  if (vertical) {
    const half = Math.floor(t.h / 2);
    const top = { x: t.x, y: t.y, w: t.w, h: side === "top" ? half : t.h - half };
    const bottom = { x: t.x, y: t.y + top.h, w: t.w, h: t.h - top.h };
    Object.assign(d, side === "top" ? top : bottom);
    Object.assign(t, side === "top" ? bottom : top);
  } else {
    const half = Math.floor(t.w / 2);
    const left = { x: t.x, y: t.y, w: side === "left" ? half : t.w - half, h: t.h };
    const right = { x: t.x + left.w, y: t.y, w: t.w - left.w, h: t.h };
    Object.assign(d, side === "left" ? left : right);
    Object.assign(t, side === "left" ? right : left);
  }
  const filled = fill(next, hole);
  return valid(filled, grid) ? filled : null;
}

/** Gives an empty rectangle to a panel that shares a whole edge with it; unchanged when none does. */
export function fill(layout, hole) {
  if (layout.some((p) => overlaps(p, hole))) return layout;
  const next = copy(layout);
  const p = next.find((q) =>
    (q.y === hole.y && q.h === hole.h && (q.x + q.w === hole.x || hole.x + hole.w === q.x))
    || (q.x === hole.x && q.w === hole.w && (q.y + q.h === hole.y || hole.y + hole.h === q.y)));
  if (!p) return layout;
  const x = Math.min(p.x, hole.x), y = Math.min(p.y, hole.y);
  Object.assign(p, { x, y, w: Math.max(p.x + p.w, hole.x + hole.w) - x, h: Math.max(p.y + p.h, hole.y + hole.h) - y });
  return next;
}

/** Puts a hidden panel back: in the first free spot (larger sizes first), or else in half of the
 *  largest panel that can be split. Null when nothing fits. */
export function add(layout, id, grid) {
  for (const [w, h] of [[6, 4], [4, 4], [6, 3], [4, 3], [3, 3], [6, 2], [4, 2], [3, 2], [2, 2]]) {
    if (w < grid.minWidth || h < grid.minHeight) continue;
    for (let y = 0; y + h <= grid.rows; y++) {
      for (let x = 0; x + w <= grid.columns; x++) {
        const spot = { id, x, y, w, h };
        if (!layout.some((p) => overlaps(p, spot))) return [...copy(layout), spot];
      }
    }
  }
  const biggest = [...layout].sort((a, b) => b.w * b.h - a.w * a.h);
  for (const t of biggest) {
    const side = t.w >= t.h ? "right" : "bottom";      // the longer side on screen: a cell is about twice as wide as tall
    for (const s of [side, side === "right" ? "bottom" : "right"]) {
      const placeholder = [...copy(layout), { id, x: -1, y: -1, w: 0, h: 0 }];
      const next = split(placeholder, id, t.id, s, grid);
      if (next) return next;
    }
  }
  return null;
}
