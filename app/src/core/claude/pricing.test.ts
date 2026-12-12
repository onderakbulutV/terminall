import { describe, expect, it } from "vitest";
import { messageCost, priceFor, usageCost } from "./pricing";
import { currentWindow, floorHour } from "./usage";

describe("pricing", () => {
  it("looks prices up through suffixes", () => {
    expect(priceFor("claude-opus-5-5")).toEqual(priceFor("claude-opus-5-5[1m]"));
    expect(priceFor("claude-opus-4-1-20250805")).toEqual([15, 75, 1.5]);
    expect(priceFor("unknown-model")).toBeNull();
  });

  it("counts cache writes", () => {
    const usage = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0,
      cache_creation: { ephemeral_1h_input_tokens: 1_000_000, ephemeral_5m_input_tokens: 0 } };
    const input = priceFor("claude-opus-5-5")![0];
    expect(usageCost("claude-opus-5-5", usage)).toBe(input + 2 * input);
  });

  it("counts advisor iterations", () => {
    const message = { model: "claude-opus-5-5", usage: { iterations: [
      { type: "message", input_tokens: 0, output_tokens: 1_000_000 },
      { type: "advisor_message", model: "claude-fable-5-2", input_tokens: 0, output_tokens: 1_000_000 },
    ] } };
    const { cost, output } = messageCost(message);
    expect(output).toBe(2_000_000);
    expect(cost).toBe(priceFor("claude-opus-5-5")![1] + priceFor("claude-fable-5-2")![1]);
  });

  it("uses a price table it is given", () => {
    expect(priceFor("my-model", { "my-model": [1, 2, 3] })).toEqual([1, 2, 3]);
  });
});

describe("usage window", () => {
  it("opens with the first message after a gap", () => {
    const H = 3600;
    const base = floorHour(1_800_000_000) + 600;          // ten past some hour
    const msgs = [base, base + H, base + 2 * H];
    expect(currentWindow(msgs, base + 3 * H, 5 * H)).toEqual({ start: base - 600, end: base - 600 + 5 * H });
    expect(currentWindow(msgs, base + 5 * H, 5 * H)).toBeNull();          // ended: the next message opens one
    const later = [...msgs, base + 6 * H];
    expect(currentWindow(later, base + 6 * H + 60, 5 * H)!.start).toBe(base - 600 + 6 * H);
    expect(currentWindow([], base, 5 * H)).toBeNull();
  });
});
