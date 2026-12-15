import { describe, expect, it } from "vitest";
import { hasTerminalTab, statusBesideName } from "./workingMark";

describe("statusBesideName", () => {
  it("leaves working out while the session's tab is open: its tab's icon turns", () => {
    expect(statusBesideName("working", true)).toBe(false);
  });

  it("says working when the session has no tab open", () => {
    expect(statusBesideName("working", false)).toBe(true);
  });

  it("always says when it waits for you, is idle or closed", () => {
    for (const status of ["input?", "idle", "closed"] as const) {
      expect(statusBesideName(status, true)).toBe(true);
      expect(statusBesideName(status, false)).toBe(true);
    }
  });
});

describe("hasTerminalTab", () => {
  it("finds the session's terminal among the open tabs", () => {
    expect(hasTerminalTab("t1", ["overview", "t1"])).toBe(true);
    expect(hasTerminalTab("t2", ["overview", "t1"])).toBe(false);
    expect(hasTerminalTab(null, ["t1"])).toBe(false);
  });
});
