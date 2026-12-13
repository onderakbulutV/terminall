// The window's settings in the main process: config.toml read once at startup, desktop.json read here and
// saved on every change, and what the dashboard's thread runs with (config.toml's settings, changed by the
// notification and alert settings chosen in the window).
import { dirname, join } from "node:path";
import { PRICES, type PriceTable } from "../../core/claude/pricing";
import { defaultConfigPath, loadConfig, type ConfigResult } from "../../core/config/configFile";
import { errorReason } from "../../core/config/files";
import { applyOverrides, configValues, type Overrides } from "../../core/config/overrides";
import { loadWindowSettings, saveWindowSettings, windowSettingsPath, type WindowSettings } from "../../core/config/windowSettings";
import type { CoreSettings } from "../../core/settings";
import { TAGS_FILE_NAME } from "../../core/tags/tags";

export interface SettingsPaths {
  config: string;
  window: string;
  tags: string;
}

/** ~/.config/terminall (or under $XDG_CONFIG_HOME): config.toml, desktop.json and session-tags.json. */
export function settingsPaths(home: string, xdgConfigHome?: string): SettingsPaths {
  const config = defaultConfigPath(home, xdgConfigHome);
  return { config, window: windowSettingsPath(config), tags: join(dirname(config), TAGS_FILE_NAME) };
}

export type SaveResult = { settings: WindowSettings; problems: string[] } | { error: string };

export class SettingsStore {
  readonly config: ConfigResult;
  /** config.toml's notification and alert values: what the window's changes are measured from. */
  readonly base: Overrides;
  /** What was wrong in config.toml or desktop.json when they were read. */
  readonly problems: string[];
  private saved: WindowSettings;

  constructor(readonly paths: SettingsPaths) {
    this.config = loadConfig(paths.config, false);
    this.base = configValues(this.config.settings);
    const loaded = loadWindowSettings(paths.window);
    this.saved = loaded.settings;
    this.problems = [...this.config.warnings, ...loaded.problems];
  }

  get current(): WindowSettings {
    return this.saved;
  }

  /** The dashboard's settings: config.toml's, with the window's notification and alert changes. */
  core(): CoreSettings {
    return applyOverrides(this.config.settings, this.base, this.saved.overrides);
  }

  /** The built-in prices with config.toml's [prices] laid over them. */
  prices(): PriceTable {
    return { ...PRICES, ...this.config.prices };
  }

  /** Checks and saves what the page sent; anything invalid is dropped. Nothing changes when the file can't
   *  be written. */
  save(data: unknown): SaveResult {
    try {
      const { settings, problems } = saveWindowSettings(this.paths.window, data, this.base);
      this.saved = settings;
      return { settings, problems };
    } catch (e) {
      return { error: `Couldn't save the settings: ${errorReason(e)}` };
    }
  }
}
