import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PRICES } from "../../core/claude/pricing";
import { DEFAULT_SETTINGS } from "../../core/settings";
import { HOME, tempDir } from "../../core/testing/fixtures";
import { settingsPaths, SettingsStore } from "./store";
import { settingsView, shortPath } from "./view";

let dir: string;
let folder: string;

beforeEach(() => {
  dir = tempDir();
  folder = join(dir, "terminall");
  mkdirSync(folder);
});

const store = () => new SettingsStore(settingsPaths("/nowhere", dir));
const config = (text: string) => writeFileSync(join(folder, "config.toml"), text);

describe("settings paths", () => {
  it("keeps the three files together, under $XDG_CONFIG_HOME when it is set", () => {
    expect(settingsPaths(HOME)).toEqual({
      config: `${HOME}/.config/terminall/config.toml`,
      window: `${HOME}/.config/terminall/desktop.json`,
      tags: `${HOME}/.config/terminall/session-tags.json`,
    });
    expect(settingsPaths(HOME, "/x").window).toBe("/x/terminall/desktop.json");
  });
});

describe("settings store", () => {
  it("starts from the defaults when there are no files", () => {
    const s = store();
    expect(s.core()).toEqual(DEFAULT_SETTINGS);
    expect(s.current.appearance.theme).toBe("dark");
    expect(s.problems).toEqual([]);
    expect(s.prices()).toEqual(PRICES);
  });

  it("lays the window's changes over config.toml's values", () => {
    config("[alerts]\nstuck_minutes = 20\n[notifications]\nsound = \"Ping\"\n[prices]\n\"my-model\" = [1, 2, 0.1]\n");
    const s = store();
    expect(s.core().stuckMinutes).toBe(20);
    expect(s.prices()["my-model"]).toEqual([1, 2, 0.1]);
    const saved = s.save({ ...s.current, overrides: { notifications: { sound: "" }, alerts: { stuck_minutes: 5 } } });
    expect(saved).not.toHaveProperty("error");
    expect(s.core()).toMatchObject({ stuckMinutes: 5, notifySound: "" });
  });

  it("forgets a change set back to config.toml's value", () => {
    config("[alerts]\nstuck_minutes = 20\n");
    const s = store();
    s.save({ ...s.current, overrides: { notifications: {}, alerts: { stuck_minutes: 20, context_warn_percent: 60 } } });
    const file = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8"));
    expect(file.overrides.alerts).toEqual({ context_warn_percent: 60 });
  });

  it("drops what isn't allowed and says so", () => {
    const s = store();
    const saved = s.save({ ...s.current, appearance: { ...s.current.appearance, theme: "neon" } });
    if ("error" in saved) throw new Error(saved.error);
    expect(saved.settings.appearance.theme).toBe("dark");
    expect(saved.problems).not.toEqual([]);
  });

  it("keeps the old settings when the file can't be written", () => {
    const s = store();
    chmodSync(folder, 0o500);
    try {
      const saved = s.save({ ...s.current, voice_locale: "tr-TR" });
      expect(saved).toHaveProperty("error");
      expect(s.current.voice_locale).toBe("en-US");
    } finally {
      chmodSync(folder, 0o700);
    }
  });

  it("reports a broken config file and keeps going", () => {
    config("[alerts\n");
    expect(store().problems).toHaveLength(1);
  });
});

describe("settings view", () => {
  it("lists the choices Settings shows", () => {
    const sounds = join(dir, "sounds");
    mkdirSync(sounds);
    writeFileSync(join(sounds, "Glass.aiff"), "");
    const view = settingsView(store(), dir, sounds);
    expect(view.sounds).toEqual(["Glass"]);
    expect(view.savedTo).toBe("~/terminall/desktop.json");
    expect(view.themes).toEqual(["dark", "dimmed", "light"]);
    expect(view.options.alerts.map((o) => o.key)).toContain("stuck_minutes");
    expect(view.voice.locales.map((l) => l.id)).toEqual(["en-US", "tr-TR"]);
  });

  it("shortens only paths in the home folder", () => {
    expect(shortPath("/Users/test/a", "/Users/test")).toBe("~/a");
    expect(shortPath("/Users/tester/a", "/Users/test")).toBe("/Users/tester/a");
  });
});
