import type { CommandApi } from "@shared/commands";
import type { TerminalApi } from "@shared/terminal";

declare global {
  interface Window {
    terminall: { terminals: TerminalApi; commands: CommandApi };
  }
}

export {};
