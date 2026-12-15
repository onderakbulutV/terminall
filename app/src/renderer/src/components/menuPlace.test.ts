import { describe, expect, it } from "vitest";
import { menuPlace } from "./menuPlace";

const view = { width: 1000, height: 800 };
const button = { left: 200, top: 100, right: 228, bottom: 128 };

describe("where a menu opens", () => {
  it("opens under its button's edge, or at the right of its row, as before", () => {
    expect(menuPlace({ anchor: button, align: "left" }, 240, 120, view)).toEqual({ left: 200, top: 132 });
    expect(menuPlace({ anchor: button, align: "right" }, 240, 120, view)).toEqual({ left: 8, top: 132 });     // kept inside
    expect(menuPlace({ anchor: { left: 0, top: 100, right: 400, bottom: 140 } }, 240, 120, view)).toEqual({ left: 156, top: 132 });
  });

  it("opens upward when there's no room below, and downward when an up menu has no room above", () => {
    const low = { left: 200, top: 740, right: 228, bottom: 768 };
    expect(menuPlace({ anchor: low, align: "left" }, 240, 200, view).top).toBe(740 - 200 - 4);
    expect(menuPlace({ anchor: button, align: "left", up: true }, 240, 80, view).top).toBe(100 - 80 - 4);
    expect(menuPlace({ anchor: { left: 200, top: 20, right: 228, bottom: 48 }, align: "left", up: true }, 240, 80, view).top).toBe(52);
  });

  it("opens at the pointer, turned left or up near the window's edges", () => {
    expect(menuPlace({ at: { x: 300, y: 200 } }, 240, 120, view)).toEqual({ left: 300, top: 200 });
    expect(menuPlace({ at: { x: 900, y: 750 } }, 240, 120, view)).toEqual({ left: 660, top: 630 });
  });

  it("never leaves the window, even when it is bigger than the room on either side", () => {
    const p = menuPlace({ anchor: { left: 980, top: 400, right: 1000, bottom: 420 }, align: "left" }, 300, 700, view);
    expect(p.left + 300).toBeLessThanOrEqual(992);
    expect(p.top).toBeGreaterThanOrEqual(8);
  });
});
