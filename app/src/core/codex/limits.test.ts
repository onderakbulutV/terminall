import { describe, expect, it } from "vitest";
import { limitsSummary, limitWindows, newestLimits, readLimits, type CodexLimits } from "./limits";

/** Seconds since the epoch of a local time. */
function local(year: number, month: number, day: number, hours: number, minutes: number): number {
  const d = new Date(2000, 0, 1);
  d.setFullYear(year, month - 1, day);
  d.setHours(hours, minutes, 0, 0);
  return d.getTime() / 1000;
}

const limits = (primary: [number, number, number] | null, secondary: [number, number, number] | null, ts = 0): CodexLimits => ({
  primary: primary && { usedPercent: primary[0], windowMinutes: primary[1], resetsAt: primary[2] },
  secondary: secondary && { usedPercent: secondary[0], windowMinutes: secondary[1], resetsAt: secondary[2] },
  plan: "plus",
  ts,
});

describe("limitsSummary", () => {
  it("leaves out a window that has reset", () => {
    const now = Date.now() / 1000;
    expect(limitsSummary(limits([40, 300, now - 60], [7, 10080, now + 86400]), now, false)).toBe("week 7%");
  });

  it("says when each window resets, in local time", () => {
    const now = local(2026, 12, 14, 10, 0);                            // a Monday
    const summary = limitsSummary(limits([12, 300, local(2026, 12, 14, 15, 20)], [3.5, 10080, local(2026, 12, 16, 9, 0)]), now);
    expect(summary).toBe("5h 12% (resets 15:20) · week 3.5% (resets Wed 09:00)");
  });

  it("names other windows in minutes, and shows nothing without limits", () => {
    expect(limitsSummary(limits([33.333333333, 60, 0], null), 0)).toBe("60m 33.3333%");
    expect(limitsSummary(null, 0)).toBe("");
  });
});

describe("reading limits", () => {
  it("keeps the windows that have a usage figure", () => {
    const read = readLimits({ primary: { used_percent: 12, window_minutes: 300, resets_at: 5 }, secondary: { window_minutes: 1 }, plan_type: "plus" }, 9);
    expect(read).toEqual({ primary: { usedPercent: 12, windowMinutes: 300, resetsAt: 5 }, secondary: null, plan: "plus", ts: 9 });
    expect(readLimits({}, 9)).toBeNull();
    expect(readLimits("nonsense", 9)).toBeNull();
  });

  it("picks the newest", () => {
    const a = limits([1, 300, 0], null, 5);
    const b = limits([2, 300, 0], null, 7);
    expect(newestLimits([a, null, b])).toBe(b);
    expect(newestLimits([])).toBeNull();
  });
});


describe("limitWindows", () => {
  it("gives the windows not reset yet, as numbers", () => {
    const limits = { primary: { usedPercent: 18, windowMinutes: 300, resetsAt: 2000 }, secondary: { usedPercent: 6, windowMinutes: 10080, resetsAt: 500 }, plan: "", ts: 0 };
    expect(limitWindows(limits, 1000)).toEqual([{ label: "5h", usedPercent: 18, resetsAt: 2000 }]);
    expect(limitWindows(null, 1000)).toEqual([]);
  });
});
