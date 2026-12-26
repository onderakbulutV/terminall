// How the saved appearance becomes the page's look: the theme, the accent, the text size and the data font.
// The values were checked in the main process; they are checked again here before they reach CSS.
import type { Appearance, Theme } from "@shared/settings";

export const THEMES: readonly Theme[] = ["dark", "dimmed", "light"];
/** The accent swatches Settings offers (any #rrggbb can be typed too). */
export const ACCENTS = ["#c4a2ff", "#79c0ff", "#56d4dd", "#7ee787", "#e3b341", "#ffa657", "#ff7b72", "#f778ba"];
export const FONT_STACKS: Record<string, string> = {
  "SF Mono": 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace',
  Menlo: "Menlo, ui-monospace, monospace",
  Monaco: "Monaco, ui-monospace, monospace",
  "Courier New": '"Courier New", Courier, ui-monospace, monospace',
};
/** The text size the page's rem sizes are drawn for. */
export const BASE_FONT_SIZE = 12.5;
const COLOR = /^#[0-9a-f]{6}$/i;

export const isColor = (value: string): boolean => COLOR.test(value);

/** A colour as it reads on the theme: on the light theme, bright colours are darkened so they read on white. */
export function tint(color: string, theme: Theme): string {
  if (theme !== "light" || !isColor(color)) return color;
  const n = parseInt(color.slice(1), 16);
  return "#" + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * 0.62).toString(16).padStart(2, "0")).join("");
}

export interface AppearanceStyle {
  theme: Theme;
  /** The accent to set over the theme's own; null keeps the theme's. */
  accent: string | null;
  /** The root font size: the page's sizes are in rem, so this scales all its text. */
  rootFontSize: string;
  fontMono: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The root font size in px: what one rem is. */
export function rootFontPx(a: Pick<Appearance, "font_size">, fontSizes: readonly [number, number] = [11, 16]): number {
  const size = clamp(Number(a.font_size) || BASE_FONT_SIZE, fontSizes[0], fontSizes[1]);
  return +((16 * size) / BASE_FONT_SIZE).toFixed(3);
}

export function appearanceStyle(a: Appearance, fontSizes?: readonly [number, number]): AppearanceStyle {
  const theme = THEMES.includes(a.theme) ? a.theme : "dark";
  return {
    theme,
    accent: isColor(a.accent) ? tint(a.accent, theme) : null,
    rootFontSize: `${rootFontPx(a, fontSizes)}px`,
    fontMono: FONT_STACKS[a.data_font] ?? FONT_STACKS["SF Mono"],
  };
}
