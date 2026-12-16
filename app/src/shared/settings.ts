// The window's settings as the page sees them: what it may change, and the choices and limits Settings shows.
// The main process loads, checks and saves them (core/config); the page only draws and asks. Keys keep the
// settings file's format (snake_case), so the page sends back exactly what it was given, changed.

export type Theme = "dark" | "dimmed" | "light";
export type VoiceLocale = "en-US" | "tr-TR";
export type VoiceMode = "toggle" | "push";

export interface Appearance {
  theme: Theme;
  /** "" uses the theme's own accent. */
  accent: string;
  font_size: number;
  data_font: string;
}

export type OverrideSection = "notifications" | "alerts";
export type OverrideValue = number | boolean | string;
export type Overrides = Record<OverrideSection, Record<string, OverrideValue>>;

export interface AgentSettings {
  enabled: boolean;
  provider: "fake" | "claude-code" | "codex" | "anthropic";
  model: string;
  instructions: string;
  rules: string;
  language: string;
  /** The most characters a step an agent writes may have (its goal and lists together): Settings › Agents. */
  step_limit: number;
  /** Whether an agent chooses the model of each step, from these (Settings › Agents); its choice is for that step
   *  only, the default models don't change. */
  step_models: boolean;
  claude_models: string[];
  codex_models: string[];
  /** How hard each step thinks: high, xhigh or max (never lower). */
  step_effort: string;
}

export interface WindowSettings {
  version: number;
  /** The Python window's panel grid: kept as it is (this window has no panel grid). */
  layout: { id: string; x: number; y: number; w: number; h: number }[];
  hidden_columns: Record<"sessions" | "files" | "commits", string[]>;
  appearance: Appearance;
  overrides: Overrides;
  agent: AgentSettings;
  voice_locale: VoiceLocale;
  voice_mode: VoiceMode;
}

/** One notification or alert setting: how to draw it, and config.toml's value it starts from. */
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

/** What Settings needs: the settings, their defaults, and the choices each page offers. */
export interface SettingsView {
  settings: WindowSettings;
  defaults: { appearance: Appearance };
  themes: Theme[];
  dataFonts: string[];
  fontSizes: [number, number];
  /** Where the settings are saved, with "~" for the home folder. */
  savedTo: string;
  options: Record<OverrideSection, OptionRow[]>;
  sounds: string[];
  voice: { locales: { id: VoiceLocale; label: string }[]; modes: VoiceMode[] };
  agent: {
    providers: AgentSettings["provider"][];
    models: string[];
    languages: string[];
    defaultRules: string;
    maxRules: number;
    maxInstructions: number;
    /** The step limits to choose from, the default first. */
    stepLimits: number[];
    /** The Claude models an agent may be allowed, and Codex's own default model ("" when unknown). */
    claudeModels: string[];
    codexDefault: string;
    /** The models Codex lists on this Mac, its newest astra first (the one its steps always may run with); [] when
     *  it lists none. */
    codexModels: string[];
    /** The effort levels a step may run at, the default first. */
    stepEfforts: string[];
    /** The Claude models a planning step may run with (with Codex's own default and its newest astra). */
    planModels: string[];
  };
  /** What was wrong in the settings or config file when they were read, for the user. */
  problems: string[];
}

export type SaveReply = { settings: WindowSettings; problems: string[] } | { error: string };

export const SettingsChannel = {
  load: "settings:load",
  save: "settings:save",
  playSound: "settings:play-sound",
  testNotification: "settings:test-notification",
} as const;

export interface SettingsApi {
  load(): Promise<SettingsView>;
  /** Checks and saves; anything invalid is dropped, and the reply says what was kept. */
  save(next: WindowSettings): Promise<SaveReply>;
  /** Plays one of the system's notification sounds, so it can be chosen by ear. */
  playSound(name: string): void;
  testNotification(): Promise<{ sent: boolean; reason: string }>;
}
