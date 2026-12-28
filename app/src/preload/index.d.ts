import type { FilesApi } from "@shared/files";
import type { AgentApi } from "@shared/agent";
import type { AgentSetupApi } from "@shared/agentSetup";
import type { CommandBarApi } from "@shared/commandBar";
import type { CommandApi } from "@shared/commands";
import type { DashboardApi } from "@shared/dashboard";
import type { LibraryApi } from "@shared/library";
import type { NotificationApi } from "@shared/notifications";
import type { QueryApi } from "@shared/queries";
import type { AnswerApi } from "@shared/questions";
import type { SettingsApi } from "@shared/settings";
import type { VoiceApi } from "@shared/voice";
import type { WindowApi } from "@shared/windowState";
import type { ChatApi } from "@shared/chat";
import type { UpdateApi } from "@shared/updates";
import type { TabLayoutApi } from "@shared/tabLayout";
import type { WorkspacesApi } from "@shared/workspaces";
import type { TerminalApi } from "@shared/terminal";

declare global {
  interface Window {
    terminall: {
      terminals: TerminalApi;
      commands: CommandApi;
      dashboard: DashboardApi;
      voice: VoiceApi;
      queries: QueryApi;
      settings: SettingsApi;
      agentSetup: AgentSetupApi;
      notifications: NotificationApi;
      answers: AnswerApi;
      library: LibraryApi;
      commandBar: CommandBarApi;
      /** The agents (shared/agent.ts); their view is queries.query("agentView"). */
      agent: AgentApi;
      workspaces: WorkspacesApi;
      windowState: WindowApi;
      chat: ChatApi;
      tabLayout: TabLayoutApi;
      updates: UpdateApi;
      files: FilesApi;
    };
  }
}

export {};
