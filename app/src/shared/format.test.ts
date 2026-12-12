import { describe, expect, it } from "vitest";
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
