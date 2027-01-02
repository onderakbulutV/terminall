// terminALL's Agent Host Protocol: commands go to an agent driver, plain-data events come back.
import type { ModelProvider } from "./agentModels";

export const AGENT_HOST_PROTOCOL = 2;

export type ToolStatus = "running" | "done" | "error";

export type TurnStatus = "completed" | "failed" | "interrupted";

/** What a permission request asks to do, in the agent's own terms: a host can check it without reading display text. */
export type Action =
  | { kind: "command"; command: string; reason?: string; cwd?: string }
  | { kind: "files"; paths: string[]; reason?: string }
  | { kind: "tool"; name: string; input: Record<string, unknown>; description?: string };

export type SubAgentStatus = "running" | "done" | "failed";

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
  | { type: "permission"; id: string; tool: string; summary: string; detail: string; action: Action }
  /** A permission request no longer waits: answered, or withdrawn by the agent. */
  | { type: "permission.answered"; id: string; allowed: boolean }
  /** `signIn`: the error is that this agent's sign-in is needed (the text is then the safe message). */
  /** `limited`: the plan is used up; with the tone "info", the agent waits for it to start over by itself. */
  | { type: "note"; text: string; tone: "info" | "error"; signIn?: ModelProvider; limited?: true }
  /** The agent's own reviewer turned something down, and told it why: nobody is asked. */
  | { type: "turned.down"; what: string; why: string }
  /** The agent finished its turn: the next message can go. `answer` is its last reply. */
  | { type: "turn.done"; status: TurnStatus; answer?: string; error?: string; signIn?: ModelProvider; limited?: true }
  /** How many tasks the agent still runs in the background; it takes a turn of its own when one ends. */
  | { type: "tasks"; running: number }
  /** One of the agent's own sub-agents: started, or ended, and the model it runs on ("" while not known). */
  | { type: "subagent"; id: string; task: string; model: string; effort?: string; status: SubAgentStatus }
  /** A step one of the agent's own sub-agents took. */
  | { type: "subagent.step"; id: string; text: string }
  /** How much of one of the plan's usage windows is used, as the CLI said (resetsAt in seconds, 0 not said). */
  | { type: "usage"; provider: ModelProvider; window: string; usedPercent: number | null; resetsAt: number;
      status: "allowed" | "warning" | "rejected" }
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
  /** How hard it thinks ("high", "xhigh", "max"). */
  effort?: string;
  /** It may only read files: no editing tools, and a read-only sandbox where the agent has one. */
  readOnly?: boolean;
  /** Without the project's own settings, which can run commands by themselves: you denied them. */
  withoutProject?: boolean;
  /** It works without you: what its commands may touch is held in (Claude Code; Codex always is). */
  fence?: Fence;
}

/** `write`: folders besides its own that it may change; `never`: files and folders it may not, wherever they are. */
export interface Fence {
  write: string[];
  never?: string[];
}

export interface AgentDriver {
  send(text: string): void;
  /** `why`: said to the agent when terminALL turned it down for you, so it can go on another way. */
  answer(permissionId: string, allow: boolean, why?: string): void;
  /** Stops the current turn; the session stays open. */
  interrupt(): Promise<void>;
  /** Adds the developer's words to the turn under way; false when no turn is under way or the agent can't take them. */
  steer?(text: string): Promise<boolean>;
  /** Ends the session and the agent's process. */
  close(): void;
}

export type DriverFactory = (start: DriverStart, host: DriverHost) => Promise<AgentDriver>;

// Streaming pieces may be gathered before they are shown; everything else is shown at once.
export const showsAtOnce = (event: AgentEvent): boolean =>
  !(event.type === "reply" || event.type === "reply.delta" || event.type === "tool" || event.type === "tool.result");
