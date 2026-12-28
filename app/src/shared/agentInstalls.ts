// Claude Code and Codex on this Mac: the user's own copy, or one terminALL downloads when the user asks for it.
import { AGENTS, PACKAGED_AGENTS, type PackagedAgent } from "./agents";

export interface AgentInstall {
  agent: PackagedAgent;
  /** ready: it can run; missing: no copy terminALL can use; restart: one was found after terminALL started. */
  state: "ready" | "missing" | "downloading" | "unpacking" | "restart";
  /** The user's own copy, not the one terminALL downloaded. */
  own: boolean;
  version: string;
  /** The version terminALL's own copy can be updated to, "" when it is the latest it knows. */
  update: string;
  /** The user's own copy that is too old to use, "" when there is none. */
  tooOld: string;
  /** How much of the download is here, 0 to 1. */
  progress: number;
  /** Bytes to download. */
  size: number;
}

const ENDING = " isn't installed. Install it in Settings › Providers.";

/** What the window says when an agent has no copy to run. */
export const notInstalled = (agent: PackagedAgent): string => AGENTS[agent].name + ENDING;

/** Whether a message says that. */
export const saysNotInstalled = (text: string): boolean =>
  PACKAGED_AGENTS.some((agent) => text.includes(notInstalled(agent)));

/** An agent that can't start because it isn't installed. */
export class NotInstalled extends Error {
  override name = "NotInstalled";
  constructor(readonly agent: PackagedAgent) {
    super(notInstalled(agent));
  }
}
