import { describe, expect, it } from "vitest";
import { minutesLabel } from "./timeLimits";

describe("a time limit's name", () => {
  it("says no limit, minutes or hours", () => {
    expect([0, 15, 30, 60, 120, 480].map(minutesLabel)).toEqual(["No limit", "15 minutes", "30 minutes", "1 hour", "2 hours", "8 hours"]);
  });
});
