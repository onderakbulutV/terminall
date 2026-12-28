import { describe, expect, it } from "vitest";
import type { OptionRow, SettingsView, WindowSettings } from "@shared/settings";
import type { SessionRow } from "@shared/dashboard";
import { firstLineColumns, groupShown, shownColumns, withGroup } from "../dashboard/columns";
import { filterPages, findPage } from "./pages";
import { alertLimits, effectiveValue, isChanged, readNumber, shownValue, withOverride } from "./values";
import { SHORTCUTS } from "./shortcuts";
import { VIEW_KEYS } from "../dashboard/viewShortcuts";
import { KEYS } from "../dashboard/dashboardKeys";

const row = (key: string, kind: OptionRow["kind"], base: OptionRow["base"], extra: Partial<OptionRow> = {}): OptionRow =>
  ({ key, label: key, help: "", unit: "", kind, min: 1, max: 100, base, locked: false, lockedValue: null, ...extra });

const settings = { overrides: { notifications: {}, alerts: { context_warn_percent: 60 } } } as unknown as WindowSettings;
const view = {
  settings,
  options: {
    notifications: [row("enabled", "bool", true), row("sound", "sound", "Glass")],
    alerts: [row("context_warn_percent", "number", 70, { unit: "%" }), row("context_alert_percent", "number", 85)],
  },
} as unknown as SettingsView;

describe("override values", () => {
  it("use the window's change, else config.toml's value", () => {
    expect(effectiveValue(view, "alerts", "context_warn_percent")).toBe(60);
    expect(effectiveValue(view, "alerts", "context_alert_percent")).toBe(85);
    expect(alertLimits(view)).toEqual({ warn: 60, alert: 85 });
    expect(alertLimits(null)).toEqual({ warn: 70, alert: 85 });
  });

  it("change one setting and leave the rest", () => {
    const next = withOverride(settings, "notifications", "sound", "");
    expect(next.overrides).toEqual({ notifications: { sound: "" }, alerts: { context_warn_percent: 60 } });
    expect(isChanged(next, "notifications", "sound")).toBe(true);
    expect(isChanged(settings, "notifications", "sound")).toBe(false);
  });

  it("read as the user sees them", () => {
    expect(shownValue(row("enabled", "bool", true), false)).toBe("off");
    expect(shownValue(row("sound", "sound", ""), "")).toBe("silent");
    expect(shownValue(row("context_window", "number", 0), 0)).toBe("0 (guess)");
    expect(shownValue(row("stuck_minutes", "number", 10, { unit: "min" }), 10)).toBe("10 min");
  });

  it("refuse a number outside the limits", () => {
    expect(readNumber(row("x", "number", 1), "50")).toEqual({ value: 50 });
    expect(readNumber(row("x", "number", 1), "500")).toEqual({ error: "x: use a number from 1 to 100" });
    expect(readNumber(row("x", "number", 1), " ")).toHaveProperty("error");
  });
});

describe("settings pages", () => {
  it("are found by their words and their settings' names", () => {
    expect(filterPages("", view).flatMap(([, p]) => p.map((x) => x.id))).toHaveLength(11);
    expect(filterPages("sign out", view)[0][1].map((p) => p.id)).toEqual(["providers", "github"]);
    expect(filterPages("chatgpt", view)[0][1].map((p) => p.id)).toEqual(["providers"]);
    expect(filterPages("step limit", view)[0][1].map((p) => p.id)).toEqual(["agents"]);
    expect(filterPages("turn on", view)[0][1].map((p) => p.id)).toEqual(["agents"]);
    expect(filterPages("theme", view)).toEqual([["terminALL", [findPage("appearance")]]]);
    expect(filterPages("context_alert", view)[0][1].map((p) => p.id)).toEqual(["alerts"]);
    expect(filterPages("sidebar", view)[0][1].map((p) => p.id)).toEqual(["shortcuts"]);
    expect(filterPages("nothing like this", view)).toEqual([]);
    expect(findPage("layout").id).toBe("appearance");
  });
});

describe("session columns", () => {
  const tagged = { tags: [{ id: "t1", name: "x", tone: 0 }] } as SessionRow;
  const plain = { tags: [] } as unknown as SessionRow;
  it("hide what Settings hides, and Tags while nothing is tagged", () => {
    expect(shownColumns([], [plain]).has("tags")).toBe(false);
    expect(shownColumns([], [plain, tagged]).has("tags")).toBe(true);
    expect(shownColumns(["cost", "model"], [plain]).has("cost")).toBe(false);
    expect(shownColumns(["cost"], [plain]).has("name")).toBe(true);
  });

  it("show and hide cost and tokens together, leaving the rest", () => {
    expect([groupShown(["c5", "cost"], "cost"), groupShown(["c5"], "cost"), groupShown(["c5"], "tokens")]).toEqual([false, true, true]);
    expect(withGroup(["up", "cost"], "cost", false)).toEqual(["up", "c5", "cost"]);
    expect(withGroup(["up", "c5", "cost", "out"], "cost", true)).toEqual(["up", "out"]);
  });

  it("fit the table's width, the ones that matter least left out first", () => {
    const ids = (hidden: string[], room: number) => firstLineColumns(shownColumns(hidden, [plain]), room).map(([id]) => id);
    const all = ["dot", "kind", "name", "project", "status", "up", "spark", "c5", "cost", "out", "ctx", "last"];
    expect(ids([], 0)).toEqual(all);
    expect(ids([], 60)).toEqual(all);
    expect(ids([], 52)).toEqual(all.filter((id) => id !== "last" && id !== "up"));
    expect(ids([], 26)).toEqual(["dot", "kind", "name", "status"]);
    expect(ids([], 5)).toEqual(["dot", "name", "status"]);
    expect(ids(["up", "spark"], 49)).toEqual(all.filter((id) => id !== "up" && id !== "spark"));   // hidden ones take no room
  });
});

describe("the keyboard shortcuts page", () => {
  it("lists exactly the Overview's one-letter keys", () => {
    const listed = SHORTCUTS.find((g) => g.title === "Overview")!.keys.map(([k]) => k).sort();
    const letters = Object.keys(KEYS).filter((k) => /^[a-z]$/.test(k));
    expect(listed).toEqual([...Object.keys(VIEW_KEYS), ...letters].sort());
  });
});
