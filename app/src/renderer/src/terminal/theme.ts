import type { ITheme } from "@xterm/xterm";
import type { Theme } from "@shared/settings";

/** The terminal's colours for each of terminALL's themes (the same colours as the rest of the window). */
const PALETTES: Record<Theme, ITheme> = {
  dark: {
    background: "#0b0d10", foreground: "#c5cad3", cursor: "#c4a2ff", cursorAccent: "#0b0d10", selectionBackground: "#c4a2ff44",
    black: "#23272e", red: "#f2727c", green: "#4cc38a", yellow: "#e5b454", blue: "#74b4ff", magenta: "#c4a2ff",
    cyan: "#5ccad3", white: "#c5cad3", brightBlack: "#7b828e", brightRed: "#ff8f97", brightGreen: "#7dd8a9",
    brightYellow: "#f3c977", brightBlue: "#9cc4f7", brightMagenta: "#d8c1ff", brightCyan: "#8be0e6", brightWhite: "#eceef2",
  },
  dimmed: {
    background: "#191c22", foreground: "#bcc3ce", cursor: "#cdb0ff", cursorAccent: "#191c22", selectionBackground: "#cdb0ff44",
    black: "#323844", red: "#f5888d", green: "#66c793", yellow: "#dcb057", blue: "#78b6f7", magenta: "#cdb0ff",
    cyan: "#62c7cf", white: "#bcc3ce", brightBlack: "#858d9a", brightRed: "#ff9ea2", brightGreen: "#8ad6ab",
    brightYellow: "#ecc677", brightBlue: "#9dc3f2", brightMagenta: "#dcc6ff", brightCyan: "#8fdde3", brightWhite: "#e2e6ed",
  },
  light: {
    background: "#eef0f3", foreground: "#2b303a", cursor: "#7048c8", cursorAccent: "#eef0f3", selectionBackground: "#7048c833",
    black: "#2b303a", red: "#c81e2c", green: "#16774c", yellow: "#875e00", blue: "#0a5fbf", magenta: "#7048c8",
    cyan: "#14707a", white: "#c2c8d1", brightBlack: "#676e7a", brightRed: "#a3101c", brightGreen: "#11613d",
    brightYellow: "#9e5600", brightBlue: "#0a4e9c", brightMagenta: "#5b36a8", brightCyan: "#0f5c64", brightWhite: "#e1e4e9",
  },
};

/** terminALL's dark theme for the terminal (what a terminal starts with). */
export const terminalTheme: ITheme = PALETTES.dark;

/** The terminal's colours for `theme`, with `accent` (null: the theme's own) for the cursor and selection. */
export function terminalThemeFor(theme: Theme, accent: string | null): ITheme {
  const base = PALETTES[theme] ?? PALETTES.dark;
  return accent ? { ...base, cursor: accent, selectionBackground: `${accent}44` } : base;
}
