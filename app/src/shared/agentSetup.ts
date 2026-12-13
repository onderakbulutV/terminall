// What Settings › General Agent Chat asks the main process besides the saved settings: which command-line
// tools are installed, the built-in instructions, and the API key in the Keychain (never shown back).

export type CliProvider = "claude-code" | "codex";

export const AgentSetupChannel = {
  tools: "agent-setup:tools",
  builtin: "agent-setup:builtin",
  keyStatus: "agent-setup:key-status",
  saveKey: "agent-setup:save-key",
  deleteKey: "agent-setup:delete-key",
} as const;

export interface AgentSetupApi {
  /** The installed version of each command-line tool ("v2.1.3"), or null when it isn't installed. */
  tools(): Promise<Record<CliProvider, string | null>>;
  /** The instructions every draft starts with. */
  builtin(): Promise<string>;
  keyStatus(): Promise<{ saved: boolean; available: boolean }>;
  saveKey(key: string): Promise<{ error: string }>;
  deleteKey(): Promise<void>;
}
