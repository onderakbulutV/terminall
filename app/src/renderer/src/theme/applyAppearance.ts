import type { Appearance } from "@shared/settings";
import { terminals } from "../terminal/sessions";
import { terminalThemeFor } from "../terminal/theme";
import { appearanceStyle } from "./appearance";

/** Puts the saved appearance on the page (theme, accent, text size, data font) and on every terminal. */
export function applyAppearance(a: Appearance, fontSizes?: readonly [number, number]): void {
  const style = appearanceStyle(a, fontSizes);
  const root = document.documentElement;
  root.dataset.theme = style.theme;
  if (style.accent) root.style.setProperty("--color-accent", style.accent);
  else root.style.removeProperty("--color-accent");
  root.style.setProperty("--font-mono", style.fontMono);
  root.style.fontSize = style.rootFontSize;
  terminals.setTheme(terminalThemeFor(style.theme, style.accent));
}
