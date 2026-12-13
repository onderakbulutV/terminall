import { describe, expect, it } from "vitest";
import type { UsageSummary } from "@shared/dashboard";
import { claudeUsage, codexUsage } from "./usageBars";

const usage = (extra: Partial<UsageSummary> = {}) => ({ open: 1, working: 0, window: null, windowCost: 2.15, windowOutput: 89_100,
  todayCost: 0, todayOutput: 0, warning: "", codexLimits: "", ...extra }) as UsageSummary;

describe("status bar usage", () => {
  it("shows Claude's window as time gone, never as a made-up usage percentage", () => {
    const u = claudeUsage(usage({ window: { start: 0, end: 18_000 } }), 9_000);
    expect(u.bars[0]).toMatchObject({ fill: 0.5, label: "5h", value: "2h 30m left", warn: false });
    expect(u.note).toBe("89.1K out · ≈$2.15");
    expect(u.bars[0].title).toContain("estimated");
    expect(claudeUsage(usage(), 0).bars[0].value).toBe("not open");
  });

  it("warns near the end of Claude's window", () => {
    expect(claudeUsage(usage({ window: { start: 0, end: 18_000 } }), 17_000).bars[0].warn).toBe(true);
  });

  it("shows Codex's own percentages, warning from 80%", () => {
    const u = codexUsage(usage({ codexWindows: [{ label: "5h", usedPercent: 18, resetsAt: 3_600 }, { label: "week", usedPercent: 85, resetsAt: 0 }] }), 0)!;
    expect(u.bars.map((b) => [b.label, b.value, b.fill, b.warn])).toEqual([["5h", "18%", 0.18, false], ["week", "85%", 0.85, true]]);
    expect(u.bars[0].title).toBe("Codex's 5h limit: 18% used · resets in 1h 0m.");
    expect(codexUsage(usage(), 0)).toBeNull();
  });
});
