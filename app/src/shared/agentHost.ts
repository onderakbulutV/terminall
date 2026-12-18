// terminALL's Agent Host Protocol: commands go to an agent driver, plain-data events come back.

export const AGENT_HOST_PROTOCOL = 1;

export type ToolStatus = "running" | "done" | "error";

export type AgentEvent =
  /** The agent's own session (to continue it later), and its model when known. */
  | { type: "session"; sessionId: string; model?: string }
  /** A reply, new or replaced as a whole; `live` while it is still being written. */
  | { type: "reply"; id: string; text: string; live: boolean }
  | { type: "reply.delta"; id: string; text: string }
  /** A tool call, new or with news; `output` is kept when an update has none. */
  | { type: "tool"; id: string; tool: string; summary: string; status: ToolStatus; output?: string }
  | { type: "tool.result"; id: string; status: ToolStatus; output: string }
  /** The agent asks before it uses a tool; answered with the `answer` command. */
  | { type: "permission"; id: string; tool: string; summary: string; detail: string }
  /** A permission request no longer waits: answered, or withdrawn by the agent. */
  | { type: "permission.answered"; id: string; allowed: boolean }
  | { type: "note"; text: string; tone: "info" | "error" }
  /** The agent finished its turn: the next message can go. */
  | { type: "turn.done" }
  /** The agent's process ended. */
  | { type: "ended" };

export interface DriverHost {
  root: string;
  emit(event: AgentEvent): void;
}

export interface DriverStart {
  cwd: string;
  model?: string;
  /** The agent's session to continue. */
  resume?: string;
}

export interface AgentDriver {
  send(text: string): void;
  answer(permissionId: string, allow: boolean): void;
  /** Stops the current turn; the session stays open. */
  interrupt(): Promise<void>;
  /** Ends the session and the agent's process. */
  close(): void;
}

export type DriverFactory = (start: DriverStart, host: DriverHost) => Promise<AgentDriver>;

// Streaming pieces may be gathered before they are shown; everything else is shown at once.
export const showsAtOnce = (event: AgentEvent): boolean =>
  !(event.type === "reply" || event.type === "reply.delta" || event.type === "tool" || event.type === "tool.result");
