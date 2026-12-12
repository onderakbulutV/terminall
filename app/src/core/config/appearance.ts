// How the window looks: theme, accent colour, text size and data font. Fonts are names from an
// allow-list, never free text, because they end up in CSS.
import { isObject } from "../json";
import { quote, type Cleaned } from "./cleaning";

export const THEMES = ["dark", "dimmed", "light"] as const;
export const DATA_FONTS = ["SF Mono", "Menlo", "Monaco", "Courier New"] as const;
export const FONT_SIZES = [11.0, 16.0] as const;

export interface Appearance {
  theme: (typeof THEMES)[number];
  /** "" uses the theme's own accent. */
  accent: string;
  font_size: number;
  data_font: (typeof DATA_FONTS)[number];
}

export const DEFAULT_APPEARANCE: Readonly<Appearance> = { theme: "dark", accent: "", font_size: 12.5, data_font: "SF Mono" };

export const defaultAppearance = (): Appearance => ({ ...DEFAULT_APPEARANCE });

const COLOR = /^#[0-9a-fA-F]{6}$/;
const CHECKS: ReadonlyMap<string, (v: unknown) => boolean> = new Map([
  ["theme", (v: unknown) => (THEMES as readonly unknown[]).includes(v)],
  ["accent", (v: unknown) => v === "" || (typeof v === "string" && COLOR.test(v))],
  ["font_size", (v: unknown) => typeof v === "number" && FONT_SIZES[0] <= v && v <= FONT_SIZES[1]],
  ["data_font", (v: unknown) => (DATA_FONTS as readonly unknown[]).includes(v)],
]);

/** The allowed values of `value`; anything else keeps the default and is reported. */
export function cleanAppearance(value: unknown): Cleaned<Appearance> {
  const out = defaultAppearance();
  if (!isObject(value)) return { value: out, problems: ["appearance is not an object — using the default look"] };
  const problems: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    const check = CHECKS.get(key);
    if (!check) problems.push(`appearance: unknown setting ${quote(key)}`);
    else if (!check(v)) problems.push(`appearance: ${key} ${quote(v)} isn't allowed — kept the default`);
    else Object.assign(out, { [key]: v });
  }
  return { value: out, problems };
}
