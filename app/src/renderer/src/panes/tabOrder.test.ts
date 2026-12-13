import { describe, expect, it } from "vitest";
import { dropIndex } from "./tabOrder";

describe("dropping a tab along the top", () => {
  it("puts it before the tab it lands on, or after it on that tab's right half", () => {
    const ids = ["o", "a", "b", "c"];
    expect(dropIndex(ids, "c", "a", false)).toBe(1);
    expect(dropIndex(ids, "c", "a", true)).toBe(2);
    expect(dropIndex(ids, "a", "c", true)).toBe(3);
    expect(dropIndex(ids, "a", "b", false)).toBe(1);
    expect(dropIndex(ids, "a", "gone", false)).toBe(3);
  });
});
