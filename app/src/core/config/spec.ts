// The settings config.toml may set: [section] key -> the CoreSettings field it changes, and its rule.
// The window's Settings checks its changes with the same rules and bounds.
import type { CoreSettings } from "../settings";

export type SettingKind = "number" | "bool" | "string" | "color" | "colors";
export type SettingValue = number | boolean | string | readonly string[];

export interface SettingSpec {
  section: string;
  key: string;
  field: keyof CoreSettings;
  kind: SettingKind;
  min?: number;
  max?: number;
}

const HOUR = 3600;
const number = (section: string, key: string, field: keyof CoreSettings, min: number, max: number): SettingSpec =>
  ({ section, key, field, kind: "number", min, max });
const of = (section: string, key: string, field: keyof CoreSettings, kind: SettingKind): SettingSpec =>
  ({ section, key, field, kind });

export const CONFIG_SETTINGS: readonly SettingSpec[] = [
  number("dashboard", "interval", "refreshInterval", 0.2, 60),
  number("dashboard", "history_hours", "historyHours", 1, 24 * 30),
  of("notifications", "enabled", "notify", "bool"),
  of("notifications", "input", "notifyInput", "bool"),
  of("notifications", "finished", "notifyFinished", "bool"),
  of("notifications", "stuck", "notifyStuck", "bool"),
  number("notifications", "min_working_seconds", "notifyMinWork", 0, 24 * HOUR),
  of("notifications", "sound", "notifySound", "string"),
  number("alerts", "stuck_minutes", "stuckMinutes", 1, 24 * 60),
  number("alerts", "context_warn_percent", "contextWarnPercent", 1, 100),
  number("alerts", "context_alert_percent", "contextAlertPercent", 1, 100),
  number("alerts", "context_window", "contextWindow", 0, 100_000_000),
  of("codex", "enabled", "codex", "bool"),
  of("shell_history", "enabled", "shellHistory", "bool"),
  of("colors", "terminal", "terminalColor", "color"),
  of("colors", "sessions", "sessionColors", "colors"),
];

const BY_NAME = new Map(CONFIG_SETTINGS.map((s) => [`${s.section}.${s.key}`, s]));
const SECTIONS = new Set(CONFIG_SETTINGS.map((s) => s.section));

export const isSection = (section: string): boolean => SECTIONS.has(section);

/** The rule for one setting; undefined when config.toml has no such setting. */
export const findSetting = (section: string, key: string): SettingSpec | undefined => BY_NAME.get(`${section}.${key}`);

const COLOR = /^#[0-9a-fA-F]{6}$/;

export type Checked = { ok: true; value: SettingValue } | { ok: false; error: string };

/** The value when it follows the setting's rule, else why not (in words for the user). */
export function checkSetting(spec: SettingSpec, value: unknown): Checked {
  switch (spec.kind) {
    case "number": {
      const min = spec.min ?? -Infinity, max = spec.max ?? Infinity;
      return typeof value === "number" && min <= value && value <= max
        ? { ok: true, value }
        : { ok: false, error: `expected a number from ${min} to ${max}` };
    }
    case "bool":
      return typeof value === "boolean" ? { ok: true, value } : { ok: false, error: "expected true or false" };
    case "string":
      return typeof value === "string" ? { ok: true, value } : { ok: false, error: "expected a string" };
    case "color":
      return isColor(value) ? { ok: true, value } : { ok: false, error: 'expected a colour like "#56d4dd"' };
    case "colors":
      if (!Array.isArray(value) || !value.length) {
        return { ok: false, error: 'expected a list of colours like ["#f778ba", "#79c0ff"]' };
      }
      return value.every(isColor) ? { ok: true, value: [...value] } : { ok: false, error: 'expected a colour like "#56d4dd"' };
  }
}

const isColor = (value: unknown): value is string => typeof value === "string" && COLOR.test(value);

/** A copy of `settings` with one setting changed. */
export function withSetting(settings: CoreSettings, spec: SettingSpec, value: SettingValue): CoreSettings {
  return { ...settings, [spec.field]: value };
}
