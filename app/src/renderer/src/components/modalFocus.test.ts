import { describe, expect, it } from "vitest";
import { nextFocus } from "./modalFocus";

describe("nextFocus", () => {
  it("keeps Tab inside the dialog, round both ways", () => {
    expect(nextFocus(2, 3, false)).toBe(0);
    expect(nextFocus(0, 3, true)).toBe(2);
    expect(nextFocus(1, 3, false)).toBe(2);
    expect(nextFocus(-1, 3, false)).toBe(0);
    expect(nextFocus(-1, 3, true)).toBe(2);
    expect(nextFocus(0, 0, false)).toBe(-1);
  });
});
