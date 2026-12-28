// The contract between the window and the main process for terminals. The window names each terminal
// (a random id) before it opens, so it can listen for its output before the first byte arrives.

export const TerminalChannel = {
  open: "terminal:open",
  write: "terminal:write",
  resize: "terminal:resize",
  close: "terminal:close",
  data: "terminal:data",
  exit: "terminal:exit",
  chooseFolder: "terminal:choose-folder",
} as const;

/** The coding agents a terminal can start with. */
export const AGENTS = { claude: "Claude Code", codex: "Codex" } as const;
export type Agent = keyof typeof AGENTS;

/** Where a terminal opens, and the agent it starts (none: just the shell). */
export interface Launch {
  cwd?: string;
  agent?: Agent;
  /** The id of the agent's session to continue (with its history) instead of starting a new one. */
  resume?: string;
  /** A job terminALL types instead of an agent (only the ones in TASKS). */
  task?: Task;
}

/** Jobs a terminal can be opened for, each one fixed command: signing GitHub CLI in to GitHub in the browser (then
 *  letting Git use that sign-in to push and pull), signing it out, and signing each agent in with its subscription
 *  or out ({claude}, {codex} and {grok}: the agent's executable). */
export const TASKS = {
  "github-sign-in": "gh auth login --hostname github.com --git-protocol https --web && gh auth setup-git",
  "github-sign-out": "gh auth logout --hostname github.com",
  "claude-sign-in": "{claude} auth login --claudeai",
  "claude-sign-out": "{claude} auth logout",
  "codex-sign-in": "{codex} login",
  "codex-sign-out": "{codex} logout",
  "grok-sign-in": "{grok} login",
  "grok-sign-out": "{grok} logout",
} as const;
export type Task = keyof typeof TASKS;

/** The agents a task names by their executable: those a terminal starts, and Grok, which only runs in the background. */
export type TaskAgent = Agent | "grok";

/** A task's command, with each agent's executable quoted for the shell. */
export function taskCommand(task: Task, executables: Record<TaskAgent, string>): string {
  const quoted = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
  return TASKS[task].replace(/\{(claude|codex|grok)\}/g, (_m, agent: TaskAgent) => quoted(executables[agent]));
}

/** What a session id to continue may look like: letters, digits and dashes only, as it is typed into the shell. */
export const RESUME_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;

/** The command typed into a new terminal to start the agent, or to continue one of its sessions. */
export function agentCommand(agent: Agent, resume?: string): string {
  if (!resume) return agent;
  return agent === "codex" ? `codex resume ${resume}` : `claude --resume ${resume}`;
}

export interface TerminalSize {
  cols: number;
  rows: number;
}

/** What the window can do with terminals: everything else stays in the main process. */
export interface TerminalApi {
  open(id: string, size: TerminalSize, launch?: Launch): Promise<void>;
  /** Asks for a folder to open a terminal in; null when the user cancelled. */
  chooseFolder(): Promise<string | null>;
  write(id: string, data: string): void;
  resize(id: string, size: TerminalSize): void;
  close(id: string): void;
  /** Output of every terminal; returns a function that stops listening. */
  onData(listener: (id: string, data: string) => void): () => void;
  /** A terminal's shell ended (exit, or the process was killed). */
  onExit(listener: (id: string, exitCode: number) => void): () => void;
}
