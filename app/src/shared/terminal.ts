// The contract between the window and the main process for terminals. The window names each terminal
// (a random id) before it opens, so it can listen for its output before the first byte arrives.

export const TerminalChannel = {
  open: "terminal:open",
  write: "terminal:write",
  resize: "terminal:resize",
  close: "terminal:close",
  data: "terminal:data",
  exit: "terminal:exit",
} as const;

export interface TerminalSize {
  cols: number;
  rows: number;
}

/** What the window can do with terminals: everything else stays in the main process. */
export interface TerminalApi {
  open(id: string, size: TerminalSize): Promise<void>;
  write(id: string, data: string): void;
  resize(id: string, size: TerminalSize): void;
  close(id: string): void;
  /** Output of every terminal; returns a function that stops listening. */
  onData(listener: (id: string, data: string) => void): () => void;
  /** A terminal's shell ended (exit, or the process was killed). */
  onExit(listener: (id: string, exitCode: number) => void): () => void;
}
