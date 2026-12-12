// config.toml: the user's changes to terminALL's defaults. Read once at startup; the result is a new
// settings object (nothing global changes) plus price overrides and warnings for the user.
import { join } from "node:path";
import type { Price } from "../claude/pricing";
import { DEFAULT_SETTINGS, type CoreSettings } from "../settings";
import { errorReason, readText } from "./files";
import { checkSetting, findSetting, isSection, withSetting } from "./spec";
import { parseToml, type TomlTable, type TomlValue } from "./toml";

export interface ConfigResult {
  settings: CoreSettings;
  /** $ per million tokens, by model name: to be laid over the built-in price table. */
  prices: Record<string, Price>;
  warnings: string[];
}

/** ~/.config/terminall/config.toml, or under $XDG_CONFIG_HOME when it is set. */
export function defaultConfigPath(home: string, xdgConfigHome?: string): string {
  return join(xdgConfigHome || join(home, ".config"), "terminall", "config.toml");
}

/** Reads a config file and returns warnings, never throws. A missing file is normal unless it was given
 *  explicitly (--config); a bad value or an unknown key is reported and keeps the default. */
export function loadConfig(path: string, explicit: boolean, base: CoreSettings = DEFAULT_SETTINGS): ConfigResult {
  const unchanged = (warnings: string[]): ConfigResult => ({ settings: base, prices: {}, warnings });
  const text = readText(path);
  if (text === null) return unchanged(explicit ? [`Config file not found: ${path}`] : []);
  if (text instanceof Error) return unchanged([`Ignoring ${path}: ${errorReason(text)}`]);
  let data: TomlTable;
  try {
    data = parseToml(text);
  } catch (e) {
    return unchanged([`Ignoring ${path}: ${errorReason(e)}`]);
  }
  return applyConfig(data, path, base);
}

/** The settings of a parsed config file laid over `base`. `path` only names the file in warnings. */
export function applyConfig(data: TomlTable, path: string, base: CoreSettings = DEFAULT_SETTINGS): ConfigResult {
  let settings = base;
  let prices: Record<string, Price> = {};
  const warnings: string[] = [];
  for (const [section, values] of Object.entries(data)) {
    if (section === "prices") {
      const read = readPrices(values);
      prices = read.prices;
      warnings.push(...read.warnings);
      continue;
    }
    if (!isSection(section) || !isTable(values)) {
      warnings.push(`${path}: unknown section [${section}]`);
      continue;
    }
    for (const [key, value] of Object.entries(values)) {
      const spec = findSetting(section, key);
      if (!spec) {
        warnings.push(`${path}: unknown setting ${section}.${key}`);
        continue;
      }
      const checked = checkSetting(spec, value);
      if (checked.ok) settings = withSetting(settings, spec, checked.value);
      else warnings.push(`${path}: ${section}.${key}: ${checked.error} — kept the default`);
    }
  }
  return { settings, prices, warnings };
}

/** [prices] "model" = [input, output, cache_read]: the valid ones, and a warning for each other. */
function readPrices(values: TomlValue): { prices: Record<string, Price>; warnings: string[] } {
  if (!isTable(values)) {
    return { prices: {}, warnings: ["[prices] must map model names to [input, output, cache_read] in $ per million tokens"] };
  }
  const entries: [string, Price][] = [];
  const warnings: string[] = [];
  for (const [model, p] of Object.entries(values)) {
    if (Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && x >= 0)) {
      entries.push([model, [p[0], p[1], p[2]] as Price]);
    } else {
      warnings.push(`prices.${model}: expected [input, output, cache_read] in $ per million tokens`);
    }
  }
  return { prices: Object.fromEntries(entries), warnings };
}

const isTable = (value: TomlValue): value is TomlTable =>
  typeof value === "object" && value !== null && !Array.isArray(value);
