import { Terminal } from "@xterm/headless";
import type { TerminalSize } from "@shared/terminal";

/**
 * A copy of what each terminal shows, kept in the main process from the shell's output. The dashboard reads it
 * where the Python app read Terminal.app's screens: a question a session asks, Codex's footer.
 */
export class Screens {
  private readonly screens = new Map<string, Terminal>();

  open(id: string, { cols, rows }: TerminalSize): void {
    this.screens.set(id, new Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 }));
  }

  write(id: string, data: string): void {
    this.screens.get(id)?.write(data);
  }

  resize(id: string, { cols, rows }: TerminalSize): void {
    this.screens.get(id)?.resize(cols, rows);
  }

  close(id: string): void {
    this.screens.get(id)?.dispose();
    this.screens.delete(id);
  }

  /** The visible lines of each terminal, as text. */
  texts(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, term] of this.screens) out[id] = visibleText(term);
    return out;
  }
}

function visibleText(term: Terminal): string {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let y = buffer.viewportY; y < buffer.viewportY + term.rows; y++) {
    lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
  }
  return lines.join("\n").replace(/\n+$/, "");
}
