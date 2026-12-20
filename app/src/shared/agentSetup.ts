// What Settings › General Agent Chat asks the main process besides the saved settings: which command-line
// tools are installed, and the built-in instructions.

export type CliProvider = "claude-code" | "codex" | "grok";

export const AgentSetupChannel = {
  tools: "agent-setup:tools",
  builtin: "agent-setup:builtin",
} as const;

export interface AgentSetupApi {
  /** The installed version of each command-line tool ("v2.1.3"), or null when it isn't installed. */
  tools(): Promise<Record<CliProvider, string | null>>;
  /** The instructions every draft starts with. */
  builtin(): Promise<string>;
}
