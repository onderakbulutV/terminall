// A Claude chat: Claude Code run through its SDK instead of a terminal, drawn by the window as a conversation. The
// main process owns each chat and sends the window its whole state whenever it changes.

export const ChatChannel = {
  start: "chat:start",
  send: "chat:send",
  answer: "chat:answer",
  interrupt: "chat:interrupt",
  close: "chat:close",
  state: "chat:state",
  list: "chat:list",
} as const;

/** One thing in the conversation. */
export type ChatItem =
  /** What you wrote. */
  | { kind: "you"; id: string; text: string }
  /** What Claude wrote (while it streams, `live`). */
  | { kind: "claude"; id: string; text: string; live?: boolean }
  /** A tool Claude used: its name, a short line about it, and (once it ran) its output. */
  | { kind: "tool"; id: string; tool: string; summary: string; status: "running" | "done" | "error"; output: string }
  /** Claude asks to use a tool: yours to allow or deny. */
  | { kind: "permission"; id: string; tool: string; summary: string; detail: string; answer: "" | "allowed" | "denied" }
  /** A note from terminALL (an error, an interruption). */
  | { kind: "note"; id: string; text: string; tone: "info" | "error" };

/** working: Claude is answering; waiting: a permission waits for you; idle: your turn; ended: the chat is closed. */
export type ChatStatus = "starting" | "working" | "waiting" | "idle" | "ended";

export interface ChatState {
  id: string;
  cwd: string;
  status: ChatStatus;
  /** Claude Code's session (to continue it in a terminal); "" until it starts. */
  sessionId: string;
  model: string;
  items: ChatItem[];
}

export interface ChatStart {
  cwd: string;
  model?: string;
  /** A Claude Code session to continue. */
  resume?: string;
  /** The ended chat it continues: its conversation is shown again above the new messages. */
  from?: string;
}

export interface ChatApi {
  start(options: ChatStart): Promise<{ id: string } | { error: string }>;
  send(id: string, text: string): Promise<void>;
  /** Answers a permission request. */
  answer(id: string, permissionId: string, allow: boolean): Promise<void>;
  /** Stops what Claude is doing now; the chat stays open. */
  interrupt(id: string): Promise<void>;
  close(id: string): Promise<void>;
  list(): Promise<ChatState[]>;
  onState(listener: (state: ChatState) => void): () => void;
}
