// Menu commands the main process hands to the window (the window decides what each does to its tabs).

export const CommandChannel = "app:command";

/** ⌘1 to ⌘8 show the tab in that place; ⌘9 the last one. */
export type TabNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type AppCommand = "open-palette" | "show-dashboard" | "new-terminal" | "close-terminal" | "next-terminal" | "previous-terminal"
  | "open-settings" | "check-updates" | "toggle-sidebar" | "toggle-side-panel" | `select-tab-${TabNumber}`;

export interface CommandApi {
  onCommand(listener: (command: AppCommand) => void): () => void;
}
