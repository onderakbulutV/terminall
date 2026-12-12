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
