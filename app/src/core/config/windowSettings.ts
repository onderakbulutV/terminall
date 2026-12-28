// The window's own settings (desktop.json next to config.toml): panel layout, hidden columns, appearance,
// notification and alert overrides, the agents and voice input. Everything read from the file or
// sent by the page goes through cleanSettings, which keeps only known keys with valid values: bad parts
// fall back to the defaults. The file keeps the Python app's format (snake_case keys), so it loads as is.
import { dirname, join } from "node:path";
import { isObject, parseLine } from "../json";
import { LOCALES, VOICE_MODES, type VoiceLocale, type VoiceMode } from "../voice/options";
import { errorReason, readText, toJsonText, writeFileAtomic } from "./files";
import { cleanAgent, defaultAgent, type AgentSettings } from "./agentSettings";
import { cleanAppearance, defaultAppearance, type Appearance } from "./appearance";
import { quote, type Cleaned } from "./cleaning";
import { cleanOverrides, noOverrides, prune, type Overrides } from "./overrides";
import { cleanHiddenColumns, cleanLayout, defaultHiddenColumns, defaultLayout, type HiddenColumns, type Panel } from "./windowLayout";

export const VERSION = 2;

/** Dictation languages (the voice module's list). */
const VOICE_LOCALES = Object.keys(LOCALES) as VoiceLocale[];

export interface WindowSettings {
  version: number;
  layout: Panel[];
  hidden_columns: HiddenColumns;
  appearance: Appearance;
  overrides: Overrides;
  agent: AgentSettings;
  voice_locale: VoiceLocale;
  voice_mode: VoiceMode;
  /** Look for a newer terminALL once a day. */
  check_updates: boolean;
}

export interface SettingsResult {
  settings: WindowSettings;
  problems: string[];
}

/** desktop.json, in the same folder as config.toml. */
export const windowSettingsPath = (configPath: string): string => join(dirname(configPath), "desktop.json");

export function defaultWindowSettings(): WindowSettings {
  return {
    version: VERSION, layout: defaultLayout(), hidden_columns: defaultHiddenColumns(), appearance: defaultAppearance(),
    overrides: noOverrides(), agent: defaultAgent(), voice_locale: "en-US", voice_mode: "toggle", check_updates: true,
  };
}

/** Valid settings built from `data`, and what had to be dropped. Never throws. */
export function cleanSettings(data: unknown): SettingsResult {
  const out = defaultWindowSettings();
  if (!isObject(data)) return { settings: out, problems: ["settings are not an object — using the defaults"] };
  const problems: string[] = [];
  const take = <T>(cleaned: Cleaned<T>): T => {
    problems.push(...cleaned.problems);
    return cleaned.value;
  };
  if (Object.hasOwn(data, "layout")) out.layout = take(cleanLayout(data.layout));
  if (Object.hasOwn(data, "hidden_columns")) {
    const { sessions, ...others } = take(cleanHiddenColumns(data.hidden_columns));
    // version 1 hid nothing by default, so an empty list there was nobody's choice
    const chosen = sessions.length > 0 || (typeof data.version === "number" && data.version >= 2);
    out.hidden_columns = { ...others, sessions: chosen ? sessions : out.hidden_columns.sessions };
  }
  if (Object.hasOwn(data, "appearance")) out.appearance = take(cleanAppearance(data.appearance));
  if (Object.hasOwn(data, "overrides")) out.overrides = take(cleanOverrides(data.overrides));
  if (Object.hasOwn(data, "agent")) out.agent = take(cleanAgent(data.agent));
  if (Object.hasOwn(data, "voice_locale")) out.voice_locale = take(cleanChoice("voice_locale", data.voice_locale, VOICE_LOCALES, "en-US"));
  if (Object.hasOwn(data, "voice_mode")) out.voice_mode = take(cleanChoice("voice_mode", data.voice_mode, VOICE_MODES, "toggle"));
  if (Object.hasOwn(data, "check_updates")) {
    if (typeof data.check_updates === "boolean") out.check_updates = data.check_updates;
    else problems.push(`check_updates: ${quote(data.check_updates)} isn't allowed — using true`);
  }
  return { settings: out, problems };
}

function cleanChoice<T extends string>(key: string, value: unknown, allowed: readonly T[], fallback: T): Cleaned<T> {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return { value: value as T, problems: [] };
  return { value: fallback, problems: [`${key}: ${quote(value)} isn't allowed — using ${fallback}`] };
}

/** Settings from `path` (the defaults when there is no file yet, or no path), and warnings. */
export function loadWindowSettings(path: string | null): SettingsResult {
  if (!path) return { settings: defaultWindowSettings(), problems: [] };
  const text = readText(path);
  if (text === null) return { settings: defaultWindowSettings(), problems: [] };
  const data = text instanceof Error ? text : parseLine(text);
  if (data instanceof Error || data === undefined) {
    const why = data instanceof Error ? errorReason(data) : "it isn't valid JSON";
    return { settings: defaultWindowSettings(), problems: [`Ignoring ${path}: ${why} — using the default layout`] };
  }
  const { settings, problems } = cleanSettings(data);
  return { settings, problems: problems.map((p) => `${path}: ${p}`) };
}

/** Cleans `data`, writes it to `path` (when given) in one step and returns what was saved. Overrides
 *  equal to `base` (config.toml's values) are dropped. Throws when the file can't be written. */
export function saveWindowSettings(path: string | null, data: unknown, base?: Overrides): SettingsResult {
  const { settings, problems } = cleanSettings(data);
  if (base) settings.overrides = prune(settings.overrides, base);
  if (path) writeFileAtomic(path, toJsonText(settings));
  return { settings, problems };
}

/** The window's colour before the page has loaded, per theme (the page's --bg). */
const BACKGROUNDS: Record<string, string> = { dark: "#0b0d10", dimmed: "#191c22", light: "#eef0f3" };

export function windowBackground(settings: WindowSettings): string {
  return BACKGROUNDS[settings.appearance.theme] ?? BACKGROUNDS.dark;
}
