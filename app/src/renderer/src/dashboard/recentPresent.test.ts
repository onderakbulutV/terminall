import { describe, expect, it } from "vitest";
import { freshCommit, freshEdit, toolTone } from "./recentPresent";

describe("the recent work panels", () => {
  it("colours the editing tool", () => {
    expect(toolTone("Write")).toContain("text-ok2");
    expect(toolTone("MultiEdit")).toContain("text-warn");
    expect(toolTone("disk")).toContain("text-muted");
  });

  it("marks fresh edits and commits", () => {
    expect([freshEdit(100, 219), freshEdit(100, 220)]).toEqual([true, false]);
    expect([freshCommit(0, 1799), freshCommit(0, 1800)]).toEqual([true, false]);
  });
});
