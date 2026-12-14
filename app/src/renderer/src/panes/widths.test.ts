import { describe, expect, it } from "vitest";
import { dragBounds, fitWidths, keyedWidth, MIDDLE_MIN, savedWidth, SIDE, SIDEBAR } from "./widths";

describe("pane widths", () => {
  it("draws the chosen widths when the window has room for them", () => {
    expect(fitWidths(1600, { sidebar: 300, side: 500 })).toEqual({ sidebar: 300, side: 500 });
  });

  it("keeps a hidden pane at 0", () => {
    expect(fitWidths(1600, { sidebar: 0, side: 500 })).toEqual({ sidebar: 0, side: 500 });
    expect(fitWidths(1600, { sidebar: 300, side: 0 })).toEqual({ sidebar: 300, side: 0 });
  });

  it("narrows the side panel first, then the sidebar, so the middle keeps its room", () => {
    // 300 + 500 + 360 = 1160: 100 too many, all from the side panel
    expect(fitWidths(1060, { sidebar: 300, side: 500 })).toEqual({ sidebar: 300, side: 400 });
    // the side panel is at its smallest; the sidebar gives the rest
    expect(fitWidths(300 + SIDE.min + MIDDLE_MIN - 50, { sidebar: 300, side: 500 })).toEqual({ sidebar: 250, side: SIDE.min });
  });

  it("stops at the smallest widths and leaves a very narrow window's middle what remains", () => {
    expect(fitWidths(600, { sidebar: 300, side: 500 })).toEqual({ sidebar: SIDEBAR.min, side: SIDE.min });
  });

  it("gives the chosen widths back when the window is wide again", () => {
    const chosen = { sidebar: 300, side: 500 };
    fitWidths(700, chosen);
    expect(fitWidths(1600, chosen)).toEqual(chosen);
  });

  it("keeps a divider inside the pane's bounds and the middle's room", () => {
    expect(dragBounds("sidebar", 1600, { sidebar: 300, side: 500 })).toEqual({ min: SIDEBAR.min, max: SIDEBAR.max });
    expect(dragBounds("side", 1600, { sidebar: 300, side: 500 })).toEqual({ min: SIDE.min, max: 1600 - MIDDLE_MIN - 300 });
    expect(dragBounds("sidebar", 1000, { sidebar: 300, side: 500 })).toEqual({ min: SIDEBAR.min, max: SIDEBAR.min });
  });

  it("reads a saved width, or falls back to the initial one", () => {
    expect(savedWidth(350, SIDEBAR)).toBe(350);
    expect(savedWidth(9000, SIDEBAR)).toBe(SIDEBAR.max);
    expect(savedWidth("wide", SIDEBAR)).toBe(SIDEBAR.initial);
    expect(savedWidth(Number.NaN, SIDE)).toBe(SIDE.initial);
  });

  it("moves a focused divider with the keys", () => {
    const bounds = { min: 220, max: 480 };
    expect(keyedWidth("ArrowRight", false, 300, bounds, "ArrowRight")).toBe(316);
    expect(keyedWidth("ArrowLeft", true, 300, bounds, "ArrowRight")).toBe(236);
    expect(keyedWidth("ArrowLeft", false, 300, bounds, "ArrowLeft")).toBe(316);
    expect(keyedWidth("Home", false, 300, bounds, "ArrowRight")).toBe(220);
    expect(keyedWidth("End", false, 300, bounds, "ArrowRight")).toBe(480);
    expect(keyedWidth("End", false, 300, { min: 320, max: Infinity }, "ArrowLeft")).toBeNull();
    expect(keyedWidth("Enter", false, 300, bounds, "ArrowRight")).toBeNull();
  });
});
