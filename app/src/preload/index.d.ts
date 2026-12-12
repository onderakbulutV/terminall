import type { CommandApi } from "@shared/commands";
import type { DashboardApi } from "@shared/dashboard";
import type { QueryApi } from "@shared/queries";
import type { VoiceApi } from "@shared/voice";
import type { TerminalApi } from "@shared/terminal";

declare global {
  interface Window {
    terminall: { terminals: TerminalApi; commands: CommandApi; dashboard: DashboardApi; voice: VoiceApi; queries: QueryApi };
  }
}

export {};
