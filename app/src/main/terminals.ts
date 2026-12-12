import type { TerminalSize } from "@shared/terminal";
import type { ShellProcess } from "../core/terminalLinks";

/** The part of a pseudo-terminal the service uses (node-pty's IPty has it). */
export interface Pty {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number }) => void): unknown;
}

export type SpawnPty = (size: TerminalSize) => Pty;

export interface TerminalEvents {
  data(id: string, data: string): void;
  exit(id: string, exitCode: number): void;
  /** A terminal opened or ended. */
  changed(): void;
}


const ID = /^[A-Za-z0-9-]{1,64}$/;

/** Keeps the open terminals by id: opens, writes, resizes and closes them, and reports their output. */
export class TerminalService {
  private readonly terminals = new Map<string, Pty>();

  constructor(
    private readonly spawn: SpawnPty,
    private readonly events: TerminalEvents,
  ) {}

  open(id: string, size: TerminalSize): void {
    if (!ID.test(id)) throw new Error("A terminal id is letters, digits and dashes.");
    if (this.terminals.has(id)) throw new Error(`Terminal ${id} is already open.`);
    const pty = this.spawn(validSize(size));
    this.terminals.set(id, pty);
    pty.onData((data) => this.events.data(id, data));
    pty.onExit(({ exitCode }) => {
      if (this.terminals.get(id) === pty) this.terminals.delete(id);
      this.events.exit(id, exitCode);
      this.events.changed();
    });
    this.events.changed();
  }

  write(id: string, data: string): void {
    this.terminals.get(id)?.write(data);
  }

  resize(id: string, size: TerminalSize): void {
    const { cols, rows } = validSize(size);
    this.terminals.get(id)?.resize(cols, rows);
  }

  close(id: string): void {
    const pty = this.terminals.get(id);
    this.terminals.delete(id);
    pty?.kill();
    if (pty) this.events.changed();
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) this.close(id);
  }

  /** Each open terminal's shell process (what the dashboard matches sessions against). */
  shells(): ShellProcess[] {
    return [...this.terminals].map(([id, pty]) => ({ id, pid: pty.pid }));
  }

  get count(): number {
    return this.terminals.size;
  }
}

/** A size a terminal can take: whole numbers from 1 to 1000, whatever the window sent. */
export function validSize(size: TerminalSize): TerminalSize {
  const clamp = (n: number) => Math.min(1000, Math.max(1, Math.floor(Number(n)) || 1));
  return { cols: clamp(size.cols), rows: clamp(size.rows) };
}
