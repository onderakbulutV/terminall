import { describe, expect, it } from "vitest";
import { contextTone, dollars, modelName, sparkHeights } from "./present";

describe("present", () => {
  it("writes dollars with cents and thousands, and nothing as a dash", () => {
    expect(dollars(1234.5)).toBe("$1,234.50");
    expect(dollars(0.004)).toBe("$0.00");
    expect(dollars(0)).toBe("-");
  });

  it("colours the context from 70% and 85%", () => {
    expect(contextTone(null)).toBe("text-faint");
    expect(contextTone(69)).toBe("text-muted");
    expect(contextTone(70)).toContain("text-warn");
    expect(contextTone(85)).toContain("text-err");
  });

  it("scales activity against the busiest bucket", () => {
    expect(sparkHeights([0, 2, 4])).toEqual([0, 0.5, 1]);
    expect(sparkHeights([0, 0])).toEqual([0, 0]);
  });

  it("drops the claude- prefix from model names", () => {
    expect(modelName("claude-opus-5-5")).toBe("opus-5-5");
    expect(modelName("")).toBe("-");
  });
});
