import { describe, expect, it } from "vitest";
import { nearEnd } from "./scrollEnd";

describe("nearEnd", () => {
  it("counts a conversation as followed within a few lines of its end", () => {
    expect(nearEnd(1000, 600, 400)).toBe(true);
    expect(nearEnd(1000, 570, 400)).toBe(true);
    expect(nearEnd(1000, 500, 400)).toBe(false);
  });
});
