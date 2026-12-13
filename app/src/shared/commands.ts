// Menu commands the main process hands to the window (the window decides what each does to its tabs).

export const CommandChannel = "app:command";

export type AppCommand = "open-palette" | "show-dashboard" | "new-terminal" | "close-terminal" | "next-terminal" | "previous-terminal"
  | "open-settings";

export interface CommandApi {
  onCommand(listener: (command: AppCommand) => void): () => void;
}
