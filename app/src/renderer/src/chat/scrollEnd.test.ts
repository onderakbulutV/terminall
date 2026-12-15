import { describe, expect, it } from "vitest";
import { followsAfterScroll, nearEnd } from "./scrollEnd";

describe("following a conversation", () => {
  it("counts a conversation as followed within a few lines of its end", () => {
    expect(nearEnd(1000, 600, 400)).toBe(true);
    expect(nearEnd(1000, 570, 400)).toBe(true);
    expect(nearEnd(1000, 500, 400)).toBe(false);
  });

  it("keeps following when an answer grew faster than the scroll to its end", () => {
    expect(followsAfterScroll(true, 600, 600, 1200, 400)).toBe(true);
    expect(followsAfterScroll(true, 600, 650, 1300, 400)).toBe(true);
  });

  it("lets go when you scroll up, and follows again back at the end", () => {
    expect(followsAfterScroll(true, 600, 450, 1000, 400)).toBe(false);
    expect(followsAfterScroll(false, 450, 500, 1000, 400)).toBe(false);
    expect(followsAfterScroll(false, 500, 600, 1000, 400)).toBe(true);
  });
});
