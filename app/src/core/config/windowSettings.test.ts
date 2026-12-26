import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import { tempDir } from "../testing/fixtures";
import { DEFAULT_APPEARANCE } from "./appearance";
import { applyOverrides, configValues, describeOptions, listSounds, prune } from "./overrides";
import { findSetting } from "./spec";
import { TABLE_COLUMNS } from "./windowLayout";
import { cleanSettings, defaultWindowSettings, loadWindowSettings, saveWindowSettings, windowBackground } from "./windowSettings";

let dir: string;

beforeEach(() => {
  dir = tempDir();
});

describe("window settings", () => {
  it("drops junk and keeps the rest", () => {
    const { settings, problems } = cleanSettings({
      layout: [
        { id: "sessions", x: 0, y: 0, w: 12, h: 4 },
        { id: "sessions", x: 0, y: 4, w: 6, h: 4 },           // twice
        { id: "details", x: 6, y: 2, w: 6, h: 4 },            // overlaps sessions
        { id: "files", x: 10, y: 4, w: 4, h: 4 },             // outside the grid
        { id: "feed", x: 0, y: 4, w: 1, h: 4 },               // narrower than the minimum
        { id: "commits", x: 0, y: 8, w: true, h: 4 },         // not a number
        { id: "<script>", x: 0, y: 8, w: 4, h: 4 },           // unknown panel
        { id: "commits", x: 0, y: 8, w: 6, h: 4 },
      ],
      hidden_columns: { sessions: ["model", "nope"], files: "all", unknown: [] },
    });
    expect(settings.layout.map((p) => p.id)).toEqual(["sessions", "commits"]);
    expect(settings.hidden_columns).toEqual({ sessions: ["model"], files: [], commits: [] });
    expect(problems).toHaveLength(8);
  });

  it("hides cost and tokens until they are chosen, and keeps what was chosen before", () => {
    const sessions = (data: unknown) => cleanSettings(data).settings.hidden_columns.sessions;
    const byDefault = ["c5", "cost", "out"];
    expect(defaultWindowSettings().hidden_columns.sessions).toEqual(byDefault);
    expect(sessions({ version: 1, hidden_columns: { sessions: [] } })).toEqual(byDefault);
    expect(sessions({ version: 1, hidden_columns: { sessions: ["up"] } })).toEqual(["up"]);
    expect(sessions({ version: 2, hidden_columns: { sessions: [] } })).toEqual([]);
  });

  it("doesn't let a table hide every column", () => {
    const { settings, problems } = cleanSettings({ hidden_columns: { commits: [...TABLE_COLUMNS.commits] } });
    expect(settings.hidden_columns.commits).toEqual([]);
    expect(problems).not.toEqual([]);
  });

  it("passes its own defaults", () => {
    expect(cleanSettings(defaultWindowSettings())).toEqual({ settings: defaultWindowSettings(), problems: [] });
  });

  it("falls back to the defaults for a broken file", () => {
    const path = join(dir, "desktop.json");
    writeFileSync(path, "{not json");
    const loaded = loadWindowSettings(path);
    expect(loaded.settings).toEqual(defaultWindowSettings());
    expect(loaded.problems).not.toEqual([]);
    writeFileSync(path, JSON.stringify(["a list"]));
    expect(loadWindowSettings(path).settings).toEqual(defaultWindowSettings());
    expect(loadWindowSettings(join(dir, "missing.json"))).toEqual({ settings: defaultWindowSettings(), problems: [] });
    expect(loadWindowSettings(null)).toEqual({ settings: defaultWindowSettings(), problems: [] });
  });

  it("replaces the file in one step", () => {
    const path = join(dir, "new", "desktop.json");
    const { settings } = saveWindowSettings(path, { layout: [] });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(settings);
    expect(settings.layout).toEqual([]);
    expect(readdirSync(join(dir, "new"))).toEqual(["desktop.json"]);             // no temporary file left behind
  });

  it("keeps only allowed appearance values", () => {
    let { settings, problems } = cleanSettings({ appearance: { theme: "light", accent: "#79c0ff", font_size: 14, data_font: "Menlo" } });
    expect(settings.appearance).toEqual({ theme: "light", accent: "#79c0ff", font_size: 14.0, data_font: "Menlo" });
    expect(problems).toEqual([]);
    ({ settings, problems } = cleanSettings({ appearance: {
      theme: "neon", accent: "red; background: url(x)", font_size: 99, data_font: "x}body{", css: "anything" } }));
    expect(settings.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(problems).toHaveLength(5);
    expect(windowBackground(settings)).toBe("#0b0d10");
    expect(windowBackground(cleanSettings({ appearance: { theme: "light" } }).settings)).toBe("#eef0f3");
  });

  it("keeps only overrides config.toml would accept", () => {
    const { settings, problems } = cleanSettings({ overrides: {
      notifications: { enabled: 1, sound: "Ping", finished: false, bogus: 1 },
      alerts: { stuck_minutes: 0, context_warn_percent: 60 },
      colors: { terminal: "#ffffff" },
    } });
    expect(settings.overrides).toEqual({ notifications: { sound: "Ping", finished: false }, alerts: { context_warn_percent: 60 } });
    expect(problems).toHaveLength(4);
    const bad = cleanSettings({ overrides: { notifications: { sound: "a'; rm -rf ~" } } }).problems;
    expect(bad[0]).toContain("sound");
  });

  it("tells true from 1 when pruning", () => {
    const base = { notifications: { enabled: true }, alerts: { stuck_minutes: 10 } };
    expect(prune({ notifications: { enabled: true }, alerts: { stuck_minutes: 10.0 } }, base)).toEqual({ notifications: {}, alerts: {} });
    expect(prune({ notifications: {}, alerts: { stuck_minutes: true } }, base)).toEqual({ notifications: {}, alerts: { stuck_minutes: true } });
  });

  it("has a config setting behind every option", () => {
    for (const [section, rows] of Object.entries(describeOptions(configValues(DEFAULT_SETTINGS)))) {
      for (const row of rows) {
        expect(findSetting(section, row.key)).toBeDefined();
        expect(row.min === null).toBe(row.kind !== "number");
      }
    }
  });

  it("applies overrides over config.toml's values, and a locked value over both", () => {
    const base = configValues(DEFAULT_SETTINGS);
    const overrides = { notifications: { enabled: false, sound: "Ping" }, alerts: { stuck_minutes: 3 } };
    const applied = applyOverrides(DEFAULT_SETTINGS, base, overrides, { "notifications.enabled": true });
    expect([applied.notify, applied.notifySound, applied.stuckMinutes, applied.notifyInput]).toEqual([true, "Ping", 3, true]);
    expect(DEFAULT_SETTINGS.notifySound).toBe("Glass");
    const rows = describeOptions(base, { "notifications.enabled": false }).notifications;
    expect(rows[0]).toMatchObject({ key: "enabled", kind: "bool", base: true, locked: true, lockedValue: false });
    expect(rows.find((r) => r.key === "min_working_seconds")).toMatchObject({ kind: "number", min: 0, max: 86400, unit: "s" });
  });

  it("lists the sounds of a folder", () => {
    const sounds = join(dir, "Sounds");
    mkdirSync(sounds);
    for (const name of ["Ping.aiff", "Glass.aiff", "readme.txt", "bad'name.aiff"]) writeFileSync(join(sounds, name), "");
    expect(listSounds(sounds)).toEqual(["Glass", "Ping"]);
    expect(listSounds(join(dir, "none"))).toEqual([]);
  });

  it("defaults voice input to English and toggle", () => {
    const d = defaultWindowSettings();
    expect([d.voice_locale, d.voice_mode]).toEqual(["en-US", "toggle"]);
  });

  it("saves and loads the voice settings", () => {
    const path = join(dir, "desktop.json");
    const saved = saveWindowSettings(path, { voice_locale: "tr-TR", voice_mode: "push" });
    expect(saved.problems).toEqual([]);
    expect([saved.settings.voice_locale, saved.settings.voice_mode]).toEqual(["tr-TR", "push"]);
    const loaded = loadWindowSettings(path);
    expect(loaded.problems).toEqual([]);
    expect([loaded.settings.voice_locale, loaded.settings.voice_mode]).toEqual(["tr-TR", "push"]);
  });

  it("refuses other voice settings", () => {
    for (const [locale, mode] of [["de-DE", "hold"], ["tr", "Toggle"], [null, 1], [["en-US"], { m: "push" }]]) {
      const { settings, problems } = cleanSettings({ voice_locale: locale, voice_mode: mode });
      expect([settings.voice_locale, settings.voice_mode]).toEqual(["en-US", "toggle"]);
      expect(problems).toHaveLength(2);
    }
    const path = join(dir, "desktop.json");
    writeFileSync(path, JSON.stringify({ voice_locale: "fr-FR", voice_mode: "push" }));
    const loaded = loadWindowSettings(path);
    expect([loaded.settings.voice_locale, loaded.settings.voice_mode]).toEqual(["en-US", "push"]);
    expect(loaded.problems).toHaveLength(1);
  });

  it("keeps the agent's settings checked, and moves an unedited old rule to the new default", () => {
    const { settings, problems } = cleanSettings({ agent: { enabled: true, provider: "codex", codex_model: "bad name", language: "Klingon",
      rules: "When you commit, write each commit message as a single English sentence, add no\n  Co-Authored-By or other "
        + "trailer lines, and make a separate commit for each feature." } });
    expect(settings.agent).toMatchObject({ enabled: true, provider: "codex", codex_model: "", language: "English" });
    expect(settings.agent.rules).toContain("never directly on main");
    expect(problems).toHaveLength(2);
  });

  it("clears Claude Code's old, never edited step models so every listed one is allowed, and keeps an edited list", () => {
    const old = ["claude-opus-5-5", "claude-fable-5-2"];
    const path = join(dir, "desktop.json");
    writeFileSync(path, JSON.stringify({ agent: { provider: "claude-code", claude_models: old, codex_models: old } }));
    const loaded = loadWindowSettings(path);
    expect(loaded.problems).toEqual([]);
    expect(loaded.settings.agent.claude_models).toEqual([]);
    expect(loaded.settings.agent.codex_models).toEqual(old);                       // only Claude Code's had that default
    for (const edited of [["claude-fable-5-2", "claude-opus-5-5"], ["claude-opus-5-5"], [...old, "claude-sonnet-5-5"]]) {
      expect(cleanSettings({ agent: { claude_models: edited } }).settings.agent.claude_models).toEqual(edited);
    }
    expect(cleanSettings({ agent: { claude_models: [" claude-opus-5-5", "claude-fable-5-2", "claude-opus-5-5"] } })
      .settings.agent.claude_models).toEqual([]);                                  // the same list once cleaned
  });

  it("keeps a one-line check command for each project folder, and drops what isn't one", () => {
    const path = join(dir, "desktop.json");
    const checks = { "/code/app": "  npm run typecheck && npm test ", "/code/api": "", "relative/x": "make test",
      "/code/two": "make\ntest", "/code/long": "x".repeat(401), "/code/num": 7 };
    writeFileSync(path, JSON.stringify({ agent: { checks } }));
    const loaded = loadWindowSettings(path);
    expect(loaded.settings.agent.checks).toEqual({ "/code/app": "npm run typecheck && npm test" });
    expect(loaded.problems).toEqual([`${path}: agent.checks: kept only one-line commands for project folders`]);
  });

  it("moves an older file's one model to Claude Code's, keeps its step models, and starts Grok on its CLI's default", () => {
    const path = join(dir, "desktop.json");
    const old = { enabled: true, provider: "claude-code", model: "claude-sonnet-5-5", instructions: "Add tests.", rules: "Be brief.",
      language: "German", step_limit: 3000, step_models: false, claude_models: ["claude-opus-5-5", "claude-sonnet-5-5"],
      codex_models: ["gpt-6.2-sol"], step_effort: "max" };
    writeFileSync(path, JSON.stringify({ agent: old }));
    const loaded = loadWindowSettings(path);
    expect(loaded.problems).toEqual([]);
    expect(loaded.settings.agent).toEqual({ ...old, model: undefined, claude_model: "claude-sonnet-5-5", codex_model: "", grok_model: "",
      grok_models: [], checks: {}, agent_minutes: 0, step_minutes: 0, commit_rules: true, watch_asks: false, helpers: false, side_by_side: false });
    expect(loaded.settings.agent).not.toHaveProperty("model");
    // saved again as the page sends it back, nothing changes
    expect(saveWindowSettings(path, loaded.settings).settings).toEqual(loaded.settings);
    expect(JSON.parse(readFileSync(path, "utf8")).agent).not.toHaveProperty("model");
    // the new setting wins over an older one left beside it; a bad older one is reported
    expect(cleanSettings({ agent: { model: "claude-x", claude_model: "" } }).settings.agent.claude_model).toBe("");
    const bad = cleanSettings({ agent: { model: 7 } });
    expect([bad.settings.agent.claude_model, bad.problems]).toEqual(["", ["agent.model: not a model id — using the CLI's default"]]);
  });

  it("saves and loads each agent's models, keeping ids its CLI doesn't list now", () => {
    const path = join(dir, "desktop.json");
    const agent = { ...defaultWindowSettings().agent, provider: "grok", grok_model: "grok-4", grok_models: ["grok-4", " grok-code-fast-1 ", "grok-4"],
      codex_model: "gpt-9-unlisted", claude_models: Array.from({ length: 12 }, (_, i) => `model-${i}`) };
    const saved = saveWindowSettings(path, { agent }).settings.agent;
    expect(saved).toMatchObject({ provider: "grok", grok_model: "grok-4", grok_models: ["grok-4", "grok-code-fast-1"], codex_model: "gpt-9-unlisted" });
    expect(saved.claude_models).toHaveLength(12);                                 // no cap
    expect(loadWindowSettings(path).settings.agent).toEqual(saved);
    expect(defaultWindowSettings().agent).toMatchObject({ claude_model: "", codex_model: "", grok_model: "", claude_models: [],
      codex_models: [], grok_models: [] });
  });
});
