import { describe, expect, it } from "vitest";
import { messageCost, priceFor, usageCost } from "./claude/pricing";
import { currentWindow, floorHour } from "./claude/usage";
import { ago, clip, fmtDur, fmtTok, oneLine, parseTs, shortPath, sparkCounts } from "./format";

describe("format", () => {
  it("durations and ages", () => {
    expect(fmtDur(12)).toBe("12s");
    expect(fmtDur(185)).toBe("3m 5s");
    expect(fmtDur(7 * 3600 + 42 * 60)).toBe("7h 42m");
    const now = 1_800_000_000;
    expect(ago(now - 30, now)).toBe("30s");
    expect(ago(now - 2 * 86400, now)).toBe("2d");
    expect(ago(0, now)).toBe("-");
  });

  it("token counts and text", () => {
    expect(fmtTok(950)).toBe("950");
    expect(fmtTok(12_300)).toBe("12.3K");
    expect(fmtTok(1_700_000)).toBe("1.7M");
    expect(fmtTok(1250)).toBe("1.2K");                     // half to even, as Python's format does
    expect(oneLine("a\n  b   c", 20)).toBe("a b c");
    expect(oneLine("x".repeat(30), 10)).toBe("x".repeat(9) + "…");
    expect(oneLine("🙂".repeat(5), 3)).toBe("🙂🙂…");          // characters, not UTF-16 units
    expect(clip("abcdef", 4)).toBe("abc…");
    expect(clip("abcdef", 4, true)).toBe("…def");
  });

  it("timestamps and paths", () => {
    expect(parseTs("2026-12-13T10:00:00Z")).toBe(Date.UTC(2026, 11, 13, 10) / 1000);
    expect(parseTs("2026-12-13T10:00:00.500+03:00")).toBe(Date.UTC(2026, 11, 13, 7, 0, 0, 500) / 1000);
    expect(parseTs("not a date")).toBe(0);
    expect(parseTs(undefined)).toBe(0);
    expect(shortPath("/Users/me/p/src/a.ts", "/Users/me", "/Users/me/p")).toBe("src/a.ts");
    expect(shortPath("/Users/me/other", "/Users/me")).toBe("~/other");
    expect(shortPath("/opt/x", "/Users/me")).toBe("/opt/x");
  });

  it("spark counts buckets oldest first", () => {
    const now = 1000;
    expect(sparkCounts([now - 10, now - 10, now - 1790], now, 3, 1800)).toEqual([1, 0, 2]);
  });
});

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
