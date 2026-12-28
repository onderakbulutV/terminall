import { Terminal } from "@xterm/headless";
import type { TerminalSize } from "@shared/terminal";
import { PROGRAM_STATUS, ProgramRecords, STATUS_REPLY, type ProgramStatus } from "../core/programStatus";

/**
 * A copy of what each terminal shows, kept in the main process from the shell's output. The dashboard reads it
 * where the Python app read Terminal.app's screens: a question a session asks, Codex's footer.
 */
export class Screens {
  private readonly screens = new Map<string, Terminal>();
  private readonly reports = new Map<string, ProgramRecords>();

  /** `answer`: writes to the terminal's program, for the one thing it may ask (whether it can report its status). */
  open(id: string, { cols, rows }: TerminalSize, answer: (data: string) => void = () => {}): void {
    const term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 });
    const records = new ProgramRecords();
    term.parser.registerOscHandler(PROGRAM_STATUS, (body) => { if (records.take(body)) answer(STATUS_REPLY); return true; });
    term.parser.registerOscHandler(133, (body) => { if (body.startsWith("A")) records.prompt(); return false; });
    term.parser.registerEscHandler({ final: "c" }, () => { records.clear(); return false; });
    this.screens.set(id, term);
    this.reports.set(id, records);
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
    this.reports.delete(id);
  }

  /** What the program in each terminal says of itself, for the ones that do. */
  programs(): Record<string, ProgramStatus> {
    return Object.fromEntries([...this.reports].flatMap(([id, records]) => { const now = records.now(); return now ? [[id, now]] : []; }));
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
