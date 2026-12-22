import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@shared/agentHost";
import { ClaudeReader } from "../drivers/claude/claudeReader";
import { CodexReader } from "../drivers/codex/codexReader";
import { claudeUsage, codexUsage, fullWindows, PlanUsage } from "./planUsage";

const NOW = 1_800_000_000;

describe("what the CLIs say about a plan's usage", () => {
  it("reads Claude Code's rate limit message", () => {
    expect(claudeUsage({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.83, resetsAt: NOW + 600 }))
      .toEqual({ provider: "claude", window: "five_hour", usedPercent: 83, resetsAt: NOW + 600, status: "warning" });
    expect(claudeUsage({ status: "rejected", rateLimitType: "seven_day", resetsAt: (NOW + 60) * 1000 }))
      .toMatchObject({ window: "seven_day", usedPercent: null, resetsAt: NOW + 60, status: "rejected" });
    expect(claudeUsage({ status: "odd" })).toBeNull();
    expect(claudeUsage(null)).toBeNull();
  });

  it("reads Codex's rate limit update, one report per window", () => {
    expect(codexUsage({ primary: { usedPercent: 97.4, windowDurationMins: 300, resetsAt: NOW + 900 },
      secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: NOW + 86400 }, credits: null })).toEqual([
      { provider: "codex", window: "5h", usedPercent: 97, resetsAt: NOW + 900, status: "warning" },
      { provider: "codex", window: "week", usedPercent: 12, resetsAt: NOW + 86400, status: "allowed" },
    ]);
    expect(codexUsage({ primary: null, secondary: { usedPercent: 100, resetsAt: null } })[0].status).toBe("rejected");
  });

  it("is told as a usage event by both readers, which leave the conversation as it was", () => {
    const events: AgentEvent[] = [];
    const claude = new ClaudeReader((e) => events.push(e), "/w");
    expect(claude.take({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: NOW } }))
      .toBe(false);
    const codex = new CodexReader((e) => events.push(e), "/w");
    expect(codex.take("account/rateLimits/updated", { rateLimits: { primary: { usedPercent: 50, resetsAt: NOW } } })).toBe(false);
    expect(events.map((e) => e.type === "usage" && `${e.provider} ${e.window} ${e.status}`)).toEqual(
      ["claude five_hour rejected", "codex primary allowed"]);
  });
});

describe("the usage every agent shares", () => {
  it("holds a provider whose window is used up until it starts over, and says when one is nearly used up", () => {
    const usage = new PlanUsage();
    usage.record({ provider: "claude", window: "five_hour", usedPercent: 60, resetsAt: NOW + 600, status: "allowed" }, NOW);
    expect([usage.full("claude", NOW), usage.near("claude", NOW)]).toEqual([[], false]);
    usage.record({ provider: "claude", window: "five_hour", usedPercent: 84, resetsAt: NOW + 600, status: "allowed" }, NOW);
    expect([usage.full("claude", NOW).length, usage.near("claude", NOW)]).toEqual([0, true]);
    usage.record({ provider: "claude", window: "five_hour", usedPercent: null, resetsAt: NOW + 600, status: "rejected" }, NOW);
    expect(fullWindows(usage, "claude", NOW)).toEqual([{ label: "5-hour", usedPercent: 100, resetsAt: NOW + 600 }]);
    usage.record({ provider: "claude", window: "seven_day_opus", usedPercent: null, resetsAt: NOW + 600, status: "rejected" }, NOW);
    expect(usage.full("claude", NOW).map((w) => w.window)).toEqual(["five_hour"]);   // one model's window holds nothing
    expect(usage.full("codex", NOW)).toEqual([]);
    expect([usage.full("claude", NOW + 601), usage.near("claude", NOW + 601)]).toEqual([[], false]);   // it started over
  });
});
