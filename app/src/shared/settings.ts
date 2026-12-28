// The window's settings as the page sees them: what it may change, and the choices and limits Settings shows.
// The main process loads, checks and saves them (core/config); the page only draws and asks. Keys keep the
// settings file's format (snake_case), so the page sends back exactly what it was given, changed.

import type { SupervisorId } from "./agents";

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
  provider: "fake" | SupervisorId;
  /** The model each agent drafts and supervises with ("" its CLI's own default), kept even when its CLI doesn't list
   *  it right now. */
  claude_model: string;
  codex_model: string;
  grok_model: string;
  instructions: string;
  rules: string;
  language: string;
  /** The most characters a step an agent writes may have (its goal and lists together): Settings › Agents. */
  step_limit: number;
  /** Whether an agent chooses the model of each step, from these (Settings › Agents); its choice is for that step
   *  only, the default models don't change. */
  step_models: boolean;
  /** Each kind of worker's allowed step models, among those its CLI lists; [] allows every listed one. */
  claude_models: string[];
  codex_models: string[];
  grok_models: string[];
  /** How hard each step thinks: high, xhigh or max (never lower). */
  step_effort: string;
  /** Each project's check command, by its folder: run before an agent there counts as done. */
  checks: Record<string, string>;
  /** Minutes an agent works on its own since you last answered, and a step's background run may take (0: no limit). */
  agent_minutes: number;
  step_minutes: number;
  /** Before an agent's branch is pushed, each commit message and the pull request are checked against the commit
   *  rules: one English sentence, no trailer lines, nothing about where or how it was tried (Settings › Agents). */
  commit_rules: boolean;
  /** While terminALL watches an agent's pull request, it asks before it pushes each fix (off: up to three are pushed). */
  watch_asks: boolean;
  /** Read-only helpers may run beside an agent's step while it works on its own (Settings › Agents; off by default). */
  helpers: boolean;
  /** An agent that works on its own may run steps that change different files at the same time (off by default). */
  side_by_side: boolean;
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
  /** Look for a newer terminALL once a day. */
  check_updates: boolean;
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
    languages: string[];
    defaultRules: string;
    maxRules: number;
    maxInstructions: number;
    /** The step limits to choose from, the default first. */
    stepLimits: number[];
    /** The time limits to choose from, in minutes, 0 (none) first. */
    agentMinutes: number[];
    stepMinutes: number[];
    /** The effort levels a step may run at, the default first. The models come from the agentModels query. */
    stepEfforts: string[];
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
