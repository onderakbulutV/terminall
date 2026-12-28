import { describe, expect, it } from "vitest";
import { cliError } from "./cli";
import { limitReached, saysLimit } from "./planLimit";
import { claudeWait, PlanUsage, RECHECK } from "./planUsage";

describe("a used-up plan", () => {
  it("is known by its code, or by how the agents say it", () => {
    for (const said of ["You've hit your session limit · resets 3pm", "You've hit your usage limit. Try again later.", "You've reached your weekly limit",
      "Claude AI usage limit reached", "5-hour limit reached ∙ resets 3pm", "You're out of extra usage"]) expect([said, saysLimit(said)]).toEqual([said, true]);
    expect(limitReached({ type: "assistant", error: "rate_limit" })).toBe(true);
    expect(limitReached({ message: "Too much", codexErrorInfo: "usageLimitExceeded" })).toBe(true);
    expect(limitReached({ message: "You've hit your usage limit.", willRetry: true })).toBe(false);
  });

  it("isn't taken from other errors", () => {
    for (const said of ["Rate limit reached: 401 requests per minute", "Codex sign-in expired.", "The turn reached the output limit",
      "context window exceeded", "Your test of the usage limit failed"]) expect([said, saysLimit(said)]).toEqual([said, false]);
    expect(cliError("codex", 1, "You've hit your usage limit.")).toMatchObject({ limited: true });
    expect(cliError("codex", 1, "boom")).toMatchObject({ limited: false });
    expect(cliError("claude", 124, "")).toMatchObject({ limited: false });
  });

  it("holds its agent for a while when no window says until when, named by one model's window when that is the one", () => {
    const usage = new PlanUsage();
    usage.usedUp("claude", 1000);
    expect(usage.full("claude", 1000).map((w) => [w.window, w.resetsAt])).toEqual([["plan", 1000 + RECHECK]]);
    expect(usage.full("claude", 1000 + RECHECK)).toEqual([]);
    const model = new PlanUsage();
    model.record({ provider: "claude", window: "seven_day_opus", usedPercent: null, resetsAt: 900_000, status: "rejected" }, 1000);
    expect(model.full("claude", 1000)).toEqual([]);
    model.usedUp("claude", 1000);
    expect(model.full("claude", 1000).map((w) => [w.window, w.resetsAt])).toEqual([["seven_day_opus", 1000 + RECHECK]]);
    model.usedUp("grok", 1000);
    expect(claudeWait({ type: "system", subtype: "api_retry", usage_limit: { rate_limit_type: "five_hour", resets_at: 5000 } }))
      .toEqual({ provider: "claude", window: "five_hour", usedPercent: null, resetsAt: 5000, status: "rejected" });
    expect(claudeWait({ type: "system", subtype: "api_retry", attempt: 1 })).toBeNull();
  });
});
