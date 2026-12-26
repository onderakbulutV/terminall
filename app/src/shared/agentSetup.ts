// What Settings asks the main process besides the saved settings: which command-line tools are installed, installing
// Claude Code and Codex, and the built-in instructions.
import type { AgentInstall } from "./agentInstalls";
import type { Agent } from "./terminal";

export type CliProvider = "claude-code" | "codex" | "grok";

export const AgentSetupChannel = {
  tools: "agent-setup:tools",
  grok: "agent-setup:grok",
  builtin: "agent-setup:builtin",
  installs: "agent-setup:installs",
  install: "agent-setup:install",
  cancelInstall: "agent-setup:cancel-install",
} as const;

export interface AgentSetupApi {
  /** The installed version of each command-line tool ("v2.1.3"), or null when it isn't installed. */
  tools(): Promise<Record<CliProvider, string | null>>;
  /** Grok's version, or null when it isn't installed: the user installs it, not terminALL. */
  grok(): Promise<string | null>;
  /** The instructions every draft starts with. */
  builtin(): Promise<string>;
  /** Claude Code and Codex on this Mac. */
  installs(): Promise<AgentInstall[]>;
  /** Downloads terminALL's own copy of an agent, or its update. Ends once it can run, or with what went wrong ("":
   *  nothing did, or it was cancelled). */
  install(agent: Agent): Promise<string>;
  cancelInstall(agent: Agent): Promise<void>;
  onInstalls(listener: (installs: AgentInstall[]) => void): () => void;
}
