import { describe, expect, it } from "vitest";
import type { PullRow } from "@shared/github";
import { ago, mergeQuestion, pullLine } from "./pulls";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const row = (p: Partial<PullRow>): PullRow => ({
  number: 7, title: "T", author: "octo", head: "h", base: "main", state: "open", draft: false, updated: "2026-12-14T11:55:00Z",
  merged: null, additions: 1, deletions: 0, review: "", checks: "none", ...p,
});

describe("pull requests as the window shows them", () => {
  it("says how long ago in one short word", () => {
    expect(ago("2026-12-14T11:59:40Z", NOW)).toBe("now");
    expect(ago("2026-12-14T11:55:00Z", NOW)).toBe("5m");
    expect(ago("2026-12-14T09:00:00Z", NOW)).toBe("3h");
    expect(ago("2026-12-11T12:00:00Z", NOW)).toBe("3d");
    expect(ago("2026-11-01T12:00:00Z", NOW)).toBe("6w");
    expect(ago(null, NOW)).toBe("");
  });

  it("puts the number, the author, the time, a draft and the review on one line", () => {
    expect(pullLine(row({ review: "approved" }), NOW)).toBe("#7 · octo · updated 5m ago · approved");
    expect(pullLine(row({ draft: true }), NOW)).toBe("#7 · octo · updated 5m ago · draft");
    expect(pullLine(row({ updated: "2026-12-14T12:00:00Z" }), NOW)).toBe("#7 · octo · updated just now");
    expect(pullLine(row({ state: "merged", merged: "2026-12-14T09:00:00Z", review: "approved" }), NOW)).toBe("#7 · octo · merged 3h ago");
  });

  it("says before merging what goes where, and how", () => {
    expect(mergeQuestion(row({ title: "Add a thing", head: "thing" }), "squash")).toEqual({
      title: "Merge #7 into main?", confirm: "Merge",
      body: "“Add a thing” (thing) goes into main as one squashed commit. This changes main on GitHub.",
    });
  });
});
