// What Settings asks the main process besides the saved settings: which command-line tools are installed, installing
// Claude Code and Codex, and the built-in instructions.
import type { AgentInstall } from "./agentInstalls";
import type { AgentId, PackagedAgent } from "./agents";

export const AgentSetupChannel = {
  versions: "agent-setup:versions",
  installed: "agent-setup:installed",
  builtin: "agent-setup:builtin",
  installs: "agent-setup:installs",
  install: "agent-setup:install",
  cancelInstall: "agent-setup:cancel-install",
} as const;

export interface AgentSetupApi {
  /** The installed version of each agent ("v2.1.3"), or null when it isn't installed. */
  versions(): Promise<Record<AgentId, string | null>>;
  /** The agents that can run now, in the list's order. Quick: it only looks where they are. */
  installed(): Promise<AgentId[]>;
  /** The instructions every draft starts with. */
  builtin(): Promise<string>;
  /** Claude Code and Codex on this Mac. */
  installs(): Promise<AgentInstall[]>;
  /** Downloads terminALL's own copy of an agent, or its update. Ends once it can run, or with what went wrong ("":
   *  nothing did, or it was cancelled). */
  install(agent: PackagedAgent): Promise<string>;
  cancelInstall(agent: PackagedAgent): Promise<void>;
  onInstalls(listener: (installs: AgentInstall[]) => void): () => void;
}
