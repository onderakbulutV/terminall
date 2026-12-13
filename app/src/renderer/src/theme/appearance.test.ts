import { describe, expect, it } from "vitest";
import { appearanceStyle, FONT_STACKS, tint } from "./appearance";

const look = { theme: "dark" as const, accent: "", font_size: 12.5, data_font: "SF Mono" };

describe("appearance", () => {
  it("keeps the theme's accent unless a colour is chosen", () => {
    expect(appearanceStyle(look)).toEqual({ theme: "dark", accent: null, rootFontSize: "16px", fontMono: FONT_STACKS["SF Mono"] });
    expect(appearanceStyle({ ...look, accent: "#79c0ff" }).accent).toBe("#79c0ff");
    expect(appearanceStyle({ ...look, accent: "red; x: y" }).accent).toBeNull();
  });

  it("darkens bright colours on the light theme only", () => {
    expect(tint("#ffffff", "light")).toBe("#9e9e9e");
    expect(tint("#ffffff", "dimmed")).toBe("#ffffff");
    expect(appearanceStyle({ ...look, theme: "light", accent: "#ffffff" }).accent).toBe("#9e9e9e");
  });

  it("scales the text and keeps it within the limits", () => {
    expect(appearanceStyle({ ...look, font_size: 11 }).rootFontSize).toBe("14.08px");
    expect(appearanceStyle({ ...look, font_size: 40 }).rootFontSize).toBe("20.48px");
  });

  it("falls back for an unknown theme or font", () => {
    const style = appearanceStyle({ ...look, theme: "neon" as never, data_font: "Comic" });
    expect(style.theme).toBe("dark");
    expect(style.fontMono).toBe(FONT_STACKS["SF Mono"]);
  });
});
