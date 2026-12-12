import type { ProcessTable } from "./system/processes";

/** An open terminal of the app, and the pid of the shell running in it. */
export interface ShellProcess {
  id: string;
  pid: number;
}

/** tty -> the app's terminal on it. A session runs in one of the app's terminals when it shares its tty: the
 *  shell owns the tty, and every program started from it (claude, codex) runs on the same one. */
export function terminalsByTty(shells: ShellProcess[], processes: ProcessTable): Map<string, string> {
  const info = processes(shells.map((s) => s.pid));
  const byTty = new Map<string, string>();
  for (const shell of shells) {
    const tty = info.get(shell.pid)?.tty;
    if (tty && tty !== "??") byTty.set(tty, shell.id);
  }
  return byTty;
}
