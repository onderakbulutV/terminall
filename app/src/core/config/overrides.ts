// The notification and alert settings changed in the window's Settings. Their values come from
// config.toml (or the defaults); the window saves only what was changed, under "overrides", so a later
// edit of config.toml still applies to everything left alone. Checked with config.toml's own rules.
import { readdirSync } from "node:fs";
import { isObject } from "../json";
import type { CoreSettings } from "../settings";
import { quote, type Cleaned } from "./cleaning";
import { checkSetting, findSetting, withSetting, type SettingSpec } from "./spec";

export type OverrideSection = "notifications" | "alerts";
export type OverrideValue = number | boolean | string;
export type Overrides = Record<OverrideSection, Record<string, OverrideValue>>;
/** "section.key" -> a value the command line set for this run (--no-notify); it wins over both. */
export type Locked = Record<string, OverrideValue>;

interface OverrideOption {
  key: string;
  label: string;
  help: string;
  unit: string;
}

const option = (key: string, label: string, help: string, unit = ""): OverrideOption => ({ key, label, help, unit });

export const OVERRIDE_OPTIONS: Record<OverrideSection, readonly OverrideOption[]> = {
  notifications: [
    option("enabled", "Notifications", "macOS notifications when a session needs you"),
    option("input", "Asks you something", "A session asks a question or for a permission"),
    option("finished", "Finished working", "A session finished its turn"),
    option("stuck", "Went quiet", "A working session wrote nothing for a while (Alerts › Stuck after)"),
    option("min_working_seconds", "Shortest turn", "Turns shorter than this don't notify “finished”", "s"),
    option("sound", "Sound", "Played with each notification"),
  ],
  alerts: [
    option("stuck_minutes", "Stuck after", "Working with nothing written for this long counts as stuck", "min"),
    option("context_warn_percent", "Context warning", "Context usage turns yellow from here…", "%"),
    option("context_alert_percent", "Context alert", "…and red from here", "%"),
    option("context_window", "Context window", "In tokens; 0 guesses it from the model and Claude Code's settings",
      "tokens"),
  ],
};

const SECTIONS = Object.keys(OVERRIDE_OPTIONS) as OverrideSection[];
const isSection = (name: string): name is OverrideSection => (SECTIONS as string[]).includes(name);
const SOUND = /^[\p{L}\p{N}_ .-]{0,64}$/u;

export const noOverrides = (): Overrides => ({ notifications: {}, alerts: {} });

/** The config rule behind an override option (every option has one). */
function specOf(section: OverrideSection, key: string): SettingSpec {
  const spec = findSetting(section, key);
  if (!spec) throw new Error(`no config setting ${section}.${key}`);
  return spec;
}

/** Known notification and alert settings with values config.toml would accept. */
export function cleanOverrides(value: unknown): Cleaned<Overrides> {
  const out = noOverrides();
  if (!isObject(value)) return { value: out, problems: ["overrides is not an object — using config.toml's values"] };
  const problems: string[] = [];
  for (const [section, values] of Object.entries(value)) {
    if (!isSection(section) || !isObject(values)) {
      problems.push(`overrides: ignored ${quote(section)}`);
      continue;
    }
    const known = new Set(OVERRIDE_OPTIONS[section].map((o) => o.key));
    for (const [key, v] of Object.entries(values)) {
      if (!known.has(key)) {
        problems.push(`overrides: unknown setting ${section}.${key.slice(0, 40)}`);
        continue;
      }
      const checked = checkOverride(section, key, v);
      if (checked.ok) out[section][key] = checked.value;
      else problems.push(`${section}.${key}: ${checked.error} — kept config.toml's value`);
    }
  }
  return { value: out, problems };
}

function checkOverride(section: OverrideSection, key: string, value: unknown):
  { ok: true; value: OverrideValue } | { ok: false; error: string } {
  const checked = checkSetting(specOf(section, key), value);
  if (!checked.ok) return checked;
  if (key === "sound" && !SOUND.test(String(checked.value))) return { ok: false, error: "expected the name of a sound" };
  return { ok: true, value: checked.value as OverrideValue };
}

/** The notification and alert settings as they are in `settings`: the values the window's changes are
 *  measured from (taken after config.toml and before the command line's flags). */
export function configValues(settings: CoreSettings): Overrides {
  const out = noOverrides();
  for (const section of SECTIONS) {
    for (const { key } of OVERRIDE_OPTIONS[section]) {
      out[section][key] = settings[specOf(section, key).field] as OverrideValue;
    }
  }
  return out;
}

/** Overrides without the ones equal to `base`: a value set back to config.toml's isn't kept
 *  (true and 1 are not the same setting). */
export function prune(overrides: Overrides, base: Overrides): Overrides {
  const out = noOverrides();
  for (const section of SECTIONS) {
    for (const [key, value] of Object.entries(overrides[section])) {
      if (value !== base[section][key]) out[section][key] = value;
    }
  }
  return out;
}

/** `settings` with every notification and alert setting set from `base`, changed by `overrides`;
 *  a locked value wins over both (the saved override stays as it is). */
export function applyOverrides(settings: CoreSettings, base: Overrides, overrides: Overrides, locked: Locked = {}):
  CoreSettings {
  let out = settings;
  for (const section of SECTIONS) {
    for (const { key } of OVERRIDE_OPTIONS[section]) {
      const name = `${section}.${key}`;
      const own = overrides[section];
      const value = Object.hasOwn(locked, name) ? locked[name]
        : Object.hasOwn(own, key) ? own[key] : base[section][key];
      out = withSetting(out, specOf(section, key), value);
    }
  }
  return out;
}

export interface OptionRow {
  key: string;
  label: string;
  help: string;
  unit: string;
  kind: "sound" | "number" | "bool";
  min: number | null;
  max: number | null;
  base: OverrideValue;
  locked: boolean;
  lockedValue: OverrideValue | null;
}

/** What the page needs to draw the notification and alert settings. */
export function describeOptions(base: Overrides, locked: Locked = {}): Record<OverrideSection, OptionRow[]> {
  const row = (section: OverrideSection, o: OverrideOption): OptionRow => {
    const spec = specOf(section, o.key);
    const name = `${section}.${o.key}`;
    const isNumber = spec.kind === "number";
    return {
      ...o,
      kind: o.key === "sound" ? "sound" : isNumber ? "number" : "bool",
      min: isNumber ? spec.min ?? null : null,
      max: isNumber ? spec.max ?? null : null,
      base: base[section][o.key],
      locked: Object.hasOwn(locked, name),
      lockedValue: Object.hasOwn(locked, name) ? locked[name] : null,
    };
  };
  return {
    notifications: OVERRIDE_OPTIONS.notifications.map((o) => row("notifications", o)),
    alerts: OVERRIDE_OPTIONS.alerts.map((o) => row("alerts", o)),
  };
}

/** The notification sounds in `dir` (macOS: /System/Library/Sounds), by name. */
export function listSounds(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => n.endsWith(".aiff") && SOUND.test(n)).map((n) => n.slice(0, -".aiff".length)).sort();
}
