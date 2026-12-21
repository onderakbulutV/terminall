// What Settings shows: the saved settings with their defaults, and the choices and limits of each page.
import type { SettingsView } from "@shared/settings";
import { AGENT_MINUTES, AGENT_PROVIDERS, DEFAULT_RULES, DRAFT_LANGUAGES, MAX_INSTRUCTIONS, MAX_RULES, STEP_EFFORTS, STEP_LIMITS,
  STEP_MINUTES } from "../../core/config/agentSettings";
import { DATA_FONTS, defaultAppearance, FONT_SIZES, THEMES } from "../../core/config/appearance";
import { describeOptions, listSounds } from "../../core/config/overrides";
import { voiceOptions } from "../../core/voice/options";
import type { SettingsStore } from "./store";

export const SOUNDS_DIR = "/System/Library/Sounds";

/** A path with "~" for the home folder. */
export const shortPath = (path: string, home: string): string =>
  home && (path === home || path.startsWith(home + "/")) ? "~" + path.slice(home.length) : path;

export function settingsView(store: SettingsStore, home: string, soundsDir = SOUNDS_DIR): SettingsView {
  return {
    settings: store.current,
    defaults: { appearance: defaultAppearance() },
    themes: [...THEMES],
    dataFonts: [...DATA_FONTS],
    fontSizes: [FONT_SIZES[0], FONT_SIZES[1]],
    savedTo: shortPath(store.paths.window, home),
    options: describeOptions(store.base),
    sounds: listSounds(soundsDir),
    voice: voiceOptions(),
    agent: {
      providers: [...AGENT_PROVIDERS], languages: [...DRAFT_LANGUAGES],
      defaultRules: DEFAULT_RULES, maxRules: MAX_RULES, maxInstructions: MAX_INSTRUCTIONS, stepLimits: [...STEP_LIMITS],
      stepEfforts: [...STEP_EFFORTS], agentMinutes: [...AGENT_MINUTES], stepMinutes: [...STEP_MINUTES],
    },
    problems: store.problems,
  };
}
