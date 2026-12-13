import { describe, expect, it } from "vitest";
import { launchRows, launchSummary, type PlanRow } from "./presets";

const row = (index: number, action: PlanRow["action"]): PlanRow =>
  ({ index, folder: `/w/${index}`, kind: "terminal", kindLabel: "Terminal", title: "", action, why: "" });

describe("opening a preset", () => {
  it("opens only what the plan says, and one failure doesn't stop the others", () => {
    const opened: number[] = [];
    const rows = launchRows([row(0, "reuse"), row(1, "open"), row(2, "open"), row(3, "skip")], (r) => {
      opened.push(r.index);
      if (r.index === 1) throw new Error("no shell");
      return { ok: true, result: "Terminal 5" };
    });
    expect(opened).toEqual([1, 2]);
    expect(rows.map((r) => r.result)).toEqual(["reused", "failed", "opened", "skipped"]);
    expect(rows[1].why).toBe("Couldn't open it: no shell");
    expect(rows[2]).toMatchObject({ terminal: "Terminal 5", why: "Opened Terminal 5." });
    expect(launchSummary("Morning", rows)).toEqual({ message: "Morning: 1 opened, 1 reused, 1 failed", warn: true });
    expect(launchSummary("Morning", rows.slice(2))).toEqual({ message: "Morning: 1 opened, 0 reused", warn: false });
  });
});
