// Reading and changing the notification and alert settings (DOM-free). Their values start as config.toml's; a
// change made in the window is saved for the window only, and setting it back to config.toml's value forgets it.
import type { OptionRow, OverrideSection, OverrideValue, SettingsView, WindowSettings } from "@shared/settings";

/** The value in use: the window's change, else config.toml's. */
export function overrideValue(settings: WindowSettings, section: OverrideSection, row: OptionRow): OverrideValue {
  const own = settings.overrides[section] ?? {};
  return Object.hasOwn(own, row.key) ? own[row.key] : row.base;
}

/** The value in use, a value locked for this run included. */
export function effectiveValue(view: SettingsView, section: OverrideSection, key: string): OverrideValue | undefined {
  const row = view.options[section]?.find((r) => r.key === key);
  if (!row) return undefined;
  return row.locked ? row.lockedValue ?? row.base : overrideValue(view.settings, section, row);
}

export function isChanged(settings: WindowSettings, section: OverrideSection, key: string): boolean {
  return Object.hasOwn(settings.overrides[section] ?? {}, key);
}

/** The settings with one notification or alert setting changed. */
export function withOverride(settings: WindowSettings, section: OverrideSection, key: string, value: OverrideValue): WindowSettings {
  return { ...settings, overrides: { ...settings.overrides, [section]: { ...settings.overrides[section], [key]: value } } };
}

/** A value as Settings shows it: "on", "silent", "0 (guess)", "10 min". */
export function shownValue(row: OptionRow, value: OverrideValue): string {
  if (row.kind === "bool") return value ? "on" : "off";
  if (row.kind === "sound") return String(value) || "silent";
  return row.key === "context_window" && !value ? "0 (guess)" : `${value}${row.unit ? " " + row.unit : ""}`;
}

/** A typed number within the row's limits, or what to tell the user. */
export function readNumber(row: OptionRow, text: string): { value: number } | { error: string } {
  const value = Number(text);
  const [min, max] = [row.min ?? -Infinity, row.max ?? Infinity];
  if (text.trim() !== "" && Number.isFinite(value) && value >= min && value <= max) return { value };
  return { error: `${row.label}: use a number from ${row.min} to ${row.max}` };
}

export interface AlertLimits {
  warn: number;
  alert: number;
}

export const DEFAULT_LIMITS: AlertLimits = { warn: 70, alert: 85 };

/** Where context usage turns yellow and red. */
export function alertLimits(view: SettingsView | null): AlertLimits {
  if (!view) return DEFAULT_LIMITS;
  const warn = effectiveValue(view, "alerts", "context_warn_percent");
  const alert = effectiveValue(view, "alerts", "context_alert_percent");
  return {
    warn: typeof warn === "number" ? warn : DEFAULT_LIMITS.warn,
    alert: typeof alert === "number" ? alert : DEFAULT_LIMITS.alert,
  };
}
