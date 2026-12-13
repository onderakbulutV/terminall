// What a chat needs from whoever answers in it (Claude Code or Codex): take your messages and permission answers, stop
// what it is doing, and end. Each engine reports into the chat's Conversation through its host.
import type { Conversation } from "./conversation";

export interface ChatEngine {
  send(text: string): void;
  /** Answers a permission request (engines that don't ask ignore it). */
  answer(permissionId: string, allow: boolean): void;
  /** Stops the current turn; the chat stays open. */
  interrupt(): Promise<void>;
  /** Ends the chat and its process. */
  close(): void;
}

/** What an engine reports to. */
export interface EngineHost {
  conversation: Conversation;
  /** The conversation changed (`now`: send it at once, else soon, as streaming text does). */
  changed(now: boolean): void;
  /** The engine's process ended by itself. */
  ended(): void;
}

export interface EngineStart {
  cwd: string;
  model?: string;
  /** The agent's session or thread to continue. */
  resume?: string;
}

export type EngineFactory = (start: EngineStart, host: EngineHost) => Promise<ChatEngine>;
