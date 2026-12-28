import { describe, expect, it } from "vitest";
import { tempDir } from "../testing/fixtures";
import type { CliTools } from "./cli";
import { EVERY, grokReport, GrokUsage } from "./grokUsage";
import { fullWindows, PlanUsage, type UsageReport } from "./planUsage";

const answer = (usedPercent: number) => JSON.stringify({ status: "ok", plan: "Plus", period: "weekly", usedPercent, resetsAt: "2027-01-02T14:00:00Z",
  payAsYouGo: { mode: "unlimited", usedCents: 0 } }, null, 2);
const RESETS = Date.parse("2027-01-02T14:00:00Z") / 1000;

describe("the Grok plan's usage", () => {
  it("is read from Grok's answer, and a plan that is used up holds Grok, also when more could be paid for", () => {
    expect(grokReport(answer(0.57))).toEqual({ provider: "grok", window: "weekly", usedPercent: 1, resetsAt: RESETS, status: "allowed" });
    const usage = new PlanUsage();
    usage.record(grokReport(answer(100))!, RESETS - 60);
    expect(fullWindows(usage, "grok", RESETS - 60)).toEqual([{ label: "weekly", usedPercent: 100, resetsAt: RESETS }]);
    for (const other of ["", "Not logged in", "{}", '{"usedPercent": null}']) expect(grokReport(other)).toBeNull();
  });

  it("is asked now and then, only where Grok is installed", async () => {
    let now = 1000, installed = false;
    const asked: string[][] = [], reports: UsageReport[] = [];
    const tools: CliTools = { draftsDir: tempDir(), find: () => (installed ? "/opt/grok" : null),
      run: async (args) => { asked.push(args); return { code: 0, stdout: answer(40), stderr: "" }; } };
    const usage = new GrokUsage(tools, (r) => reports.push(r), () => now);
    usage.refresh();
    installed = true;
    usage.refresh();
    usage.refresh();
    now += EVERY;
    usage.refresh();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual([["/opt/grok", "usage", "--json"], ["/opt/grok", "usage", "--json"]]);
    expect(reports.map((r) => r.usedPercent)).toEqual([40, 40]);
  });
});
