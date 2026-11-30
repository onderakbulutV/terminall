// The layout editor's operations (src/terminall/desktop/web/layout.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { add, fill, move, split, swap, valid } from "../../src/terminall/desktop/web/layout.js";

const grid = { columns: 12, rows: 12, minWidth: 2, minHeight: 2 };
const DEFAULT = [
  { id: "sessions", x: 0, y: 0, w: 12, h: 3 },
  { id: "details", x: 0, y: 3, w: 6, h: 5 },
  { id: "files", x: 6, y: 3, w: 6, h: 5 },
  { id: "feed", x: 0, y: 8, w: 6, h: 4 },
  { id: "commits", x: 6, y: 8, w: 6, h: 4 },
];
const at = (layout, id) => { const { x, y, w, h } = layout.find((p) => p.id === id); return [x, y, w, h]; };

test("a full grid has no room for a plain move", () => {
  assert.equal(move(DEFAULT, "feed", 0, 7, grid), null);
});

test("swapping trades places and sizes, and leaves the input alone", () => {
  const next = swap(DEFAULT, "sessions", "feed");
  assert.deepEqual(at(next, "sessions"), [0, 8, 6, 4]);
  assert.deepEqual(at(next, "feed"), [0, 0, 12, 3]);
  assert.deepEqual(at(DEFAULT, "sessions"), [0, 0, 12, 3]);
  assert.ok(valid(next, grid));
});

test("splitting puts the dragged panel in one half and fills the space it left", () => {
  // feed onto the top edge of details: feed takes details' top half, details grows down into feed's old spot
  const next = split(DEFAULT, "feed", "details", "top", grid);
  assert.deepEqual(at(next, "feed"), [0, 3, 6, 2]);
  assert.deepEqual(at(next, "details"), [0, 5, 6, 7]);
  assert.deepEqual(at(next, "commits"), [6, 8, 6, 4]);
  assert.ok(valid(next, grid));

  const right = split(DEFAULT, "commits", "sessions", "right", grid);
  assert.deepEqual(at(right, "sessions"), [0, 0, 6, 3]);
  assert.deepEqual(at(right, "commits"), [6, 0, 6, 3]);
  assert.deepEqual(at(right, "files"), [6, 3, 6, 9]);                    // files grows down into the space
});

test("a panel too small to split is refused", () => {
  assert.equal(split(DEFAULT, "feed", "sessions", "top", grid), null);       // 3 rows can't make two of 2
});

test("a hole is only given to a panel that lines up with it", () => {
  const layout = [{ id: "a", x: 0, y: 0, w: 6, h: 4 }, { id: "b", x: 6, y: 0, w: 6, h: 2 }];
  assert.deepEqual(fill(layout, { x: 6, y: 2, w: 6, h: 2 }), [layout[0], { id: "b", x: 6, y: 0, w: 6, h: 4 }]);
  assert.equal(fill(layout, { x: 0, y: 4, w: 12, h: 2 }), layout);        // nobody spans the whole width
});

test("adding to a full grid splits the largest panel", () => {
  const full = DEFAULT.filter((p) => p.id !== "commits").map((p) => (p.id === "feed" ? { ...p, w: 12 } : p));
  const next = add(full, "commits", grid);
  assert.ok(valid(next, grid));
  assert.equal(next.length, 5);
  assert.deepEqual(at(next, "commits"), [6, 8, 6, 4]);                    // feed (12×4) was split side by side
  assert.deepEqual(at(next, "feed"), [0, 8, 6, 4]);
});

test("adding uses free space first", () => {
  const next = add(DEFAULT.filter((p) => p.id !== "files"), "files", grid);
  assert.deepEqual(at(next, "files"), [6, 3, 6, 4]);
});
