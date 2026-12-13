import { describe, expect, it } from "vitest";
import { dashboardKey, isTypingTarget } from "./dashboardKeys";

const free = { free: true, typing: false, modified: false };

describe("the dashboard's keys", () => {
  it("open the Library, the presets, General Agent Chat and the command field", () => {
    expect(dashboardKey("s", free)).toBe("library");
    expect(dashboardKey("p", free)).toBe("presets");
    expect(dashboardKey("g", free)).toBe("agent");
    expect(dashboardKey("/", free)).toBe("command");
    expect(dashboardKey("Escape", free)).toBe("cancel");
    expect(dashboardKey("x", free)).toBeNull();
  });

  it("leave keys alone in text fields, terminals, views and with a modifier", () => {
    expect(dashboardKey("s", { ...free, typing: true })).toBeNull();
    expect(dashboardKey("s", { ...free, free: false })).toBeNull();
    expect(dashboardKey("p", { ...free, modified: true })).toBeNull();
  });

  it("know a text field or a terminal", () => {
    const at = (match: boolean) => ({ closest: () => (match ? {} : null) });
    expect(isTypingTarget(at(true))).toBe(true);
    expect(isTypingTarget(at(false))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
