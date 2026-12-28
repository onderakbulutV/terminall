// The contract between the window and the main process for terminals. The window names each terminal
// (a random id) before it opens, so it can listen for its output before the first byte arrives.
import { AGENT_IDS, AGENTS, isAgentId, type AgentId, type AgentInfo } from "./agents";

export const TerminalChannel = {
  open: "terminal:open",
  write: "terminal:write",
  resize: "terminal:resize",
  close: "terminal:close",
  data: "terminal:data",
  exit: "terminal:exit",
  chooseFolder: "terminal:choose-folder",
} as const;

/** The coding agents a terminal can start with: every one. */
export type Agent = AgentId;

/** Where a terminal opens, and the agent it starts (none: just the shell). */
export interface Launch {
  cwd?: string;
  agent?: Agent;
  /** The id of the agent's session to continue (with its history) instead of starting a new one. */
  resume?: string;
  /** A job terminALL types instead of an agent (only the ones in TASKS). */
  task?: Task;
}

/** Each agent's command that signs it in, or out, under its task's name ("claude-sign-in"). */
function signTasks<Kind extends "sign-in" | "sign-out">(kind: Kind, command: (a: AgentInfo) => string): Record<`${Agent}-${Kind}`, string> {
  return Object.fromEntries(AGENT_IDS.map((id) => [`${id}-${kind}`, command(AGENTS[id]).replace("{exe}", `{${id}}`)])) as Record<`${Agent}-${Kind}`, string>;
}

/** Jobs a terminal can be opened for, each one fixed command: signing GitHub CLI in to GitHub in the browser (then
 *  letting Git use that sign-in to push and pull), signing it out, and signing each agent in with its subscription
 *  or out ({claude}: Claude Code's executable, and so on). */
export const TASKS = {
  "github-sign-in": "gh auth login --hostname github.com --git-protocol https --web && gh auth setup-git",
  "github-sign-out": "gh auth logout --hostname github.com",
  ...signTasks("sign-in", (a) => a.signIn),
  ...signTasks("sign-out", (a) => a.signOut),
};
export type Task = keyof typeof TASKS;

/** A task's command, with each agent's executable quoted for the shell. */
export function taskCommand(task: Task, executables: Record<Agent, string>): string {
  const quoted = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
  return TASKS[task].replace(/\{(\w+)\}/g, (whole, agent: string) => (isAgentId(agent) ? quoted(executables[agent]) : whole));
}

/** What a session id to continue may look like: letters, digits and dashes only, as it is typed into the shell. */
export const RESUME_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;

/** The command typed into a new terminal to start the agent, or to continue one of its sessions. */
export function agentCommand(agent: Agent, resume?: string): string {
  const { command, resume: continues } = AGENTS[agent];
  return resume && continues ? continues(resume) : command;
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
