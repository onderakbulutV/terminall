import { describe, expect, it } from "vitest";
import { terminalTheme, terminalThemeFor } from "./theme";

describe("terminal theme", () => {
  it("follows the window's theme and accent", () => {
    expect(terminalThemeFor("dark", null)).toBe(terminalTheme);
    expect(terminalThemeFor("light", null).background).toBe("#eef0f3");
    expect(terminalThemeFor("dimmed", "#79c0ff")).toMatchObject({ background: "#191c22", cursor: "#79c0ff", selectionBackground: "#79c0ff44" });
  });
});
