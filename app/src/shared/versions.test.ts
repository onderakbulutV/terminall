import { describe, expect, it } from "vitest";
import { compareVersions, versionIn } from "./versions";

describe("versions", () => {
  it("finds the first version in a text and compares part by part", () => {
    expect(["Opus 5.6", "GPT-6.3-Astra", "0.177.4-darwin-arm64", "Haiku"].map(versionIn)).toEqual(["5.6", "6.3", "0.177.4", ""]);
    expect(compareVersions("5.10", "5.9")).toBeGreaterThan(0);
    expect(compareVersions("6", "6.1")).toBeLessThan(0);
    expect(compareVersions("6.0", "6")).toBe(0);
  });
});
