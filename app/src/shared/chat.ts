// A chat: Claude Code or Codex run through its SDK instead of a terminal, drawn by the window as a conversation. The
// main process owns each chat and sends the window its whole state whenever it changes.

/** Who answers in a chat. */
export type ChatAgent = "claude" | "codex";

export const ChatChannel = {
  start: "chat:start",
  send: "chat:send",
  answer: "chat:answer",
  interrupt: "chat:interrupt",
  close: "chat:close",
  forget: "chat:forget",
  state: "chat:state",
  list: "chat:list",
} as const;

/** One thing in the conversation. */
export type ChatItem =
  /** What you wrote. */
  | { kind: "you"; id: string; text: string }
  /** What the agent wrote (while it streams, `live`). */
  | { kind: "reply"; id: string; text: string; live?: boolean }
  /** A tool Claude used: its name, a short line about it, and (once it ran) its output. */
  | { kind: "tool"; id: string; tool: string; summary: string; status: "running" | "done" | "error"; output: string }
  /** The agent asks to use a tool: yours to allow or deny. */
  | { kind: "permission"; id: string; tool: string; summary: string; detail: string; answer: "" | "allowed" | "denied" }
  /** A note from terminALL (an error, an interruption). */
  | { kind: "note"; id: string; text: string; tone: "info" | "error" };

/** working: the agent is answering; waiting: a permission waits for you; idle: your turn; ended: the chat is closed. */
export type ChatStatus = "starting" | "working" | "waiting" | "idle" | "ended";

export interface ChatState {
  id: string;
  agent: ChatAgent;
  cwd: string;
  status: ChatStatus;
  /** The agent's own session or thread (to continue it later); "" until it starts. */
  sessionId: string;
  model: string;
  items: ChatItem[];
  /** The workspace it was started from: it is listed under it. */
  workspace?: string;
}

export interface ChatStart {
  agent: ChatAgent;
  cwd: string;
  model?: string;
  /** The agent's session or thread to continue. */
  resume?: string;
  /** The ended chat it continues, in place: same id, its conversation kept above the new messages. */
  from?: string;
  workspace?: string;
}

/** The chat's id, or why it didn't start (`notInstalled`: its agent has no copy to run). */
export type ChatStarted = { id: string } | { error: string; notInstalled?: true };

export interface ChatApi {
  start(options: ChatStart): Promise<ChatStarted>;
  send(id: string, text: string): Promise<void>;
  /** Answers a permission request. */
  answer(id: string, permissionId: string, allow: boolean): Promise<void>;
  /** Stops what the agent is doing now; the chat stays open. */
  interrupt(id: string): Promise<void>;
  close(id: string): Promise<void>;
  /** Closes a chat and drops it from the kept chats. */
  forget(id: string): Promise<void>;
  /** The chats running now and the ones kept from before, newest first. */
  list(): Promise<ChatState[]>;
  onState(listener: (state: ChatState) => void): () => void;
}
