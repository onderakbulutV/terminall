// Claude Code and Codex on this Mac: the user's own copy, or one terminALL downloads when the user asks for it.
import { AGENTS, type Agent } from "./terminal";

export interface AgentInstall {
  agent: Agent;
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

export const isAgent = (v: unknown): v is Agent => typeof v === "string" && Object.hasOwn(AGENTS, v);

const ENDING = " isn't installed. Install it in Settings › Coding Agents.";

/** What the window says when an agent has no copy to run. */
export const notInstalled = (agent: Agent): string => AGENTS[agent] + ENDING;

/** Whether a message says that. */
export const saysNotInstalled = (text: string): boolean =>
  (Object.keys(AGENTS) as Agent[]).some((agent) => text.includes(notInstalled(agent)));

/** An agent that can't start because it isn't installed. */
export class NotInstalled extends Error {
  override name = "NotInstalled";
  constructor(readonly agent: Agent) {
    super(notInstalled(agent));
  }
}
