// When each recorded shell ran its commands, so polling events of the same runs can be left out.
import { isTerminalKey, TERM_PREFIX, type FlowEvent, type ShellCommand } from "./source";

/** A polling event this close to a recorded command of the same shell is the same run (seconds). */
export const POLL_SLACK = 3.0;
export const TERMINAL_RESCAN = 2.5;

interface Instance {
  started: number;     // when this instance of the shell started
  starts: number[];    // its commands' starts, in order
  ends: number[];      // and their ends (the next command's start when the finish wasn't recorded)
}

/** How many of the sorted `values` are <= x (Python's bisect_right). */
function countUpTo(values: number[], x: number): number {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A polling event is matched by the shell that started the command (its pid and tty, and the instance of
 *  that pid running then) and by time, never by its text. */
export class RecordedRuns {
  private readonly instances = new Map<string, Instance[]>();   // "pid|tty" -> instances, oldest first

  constructor(commands: ShellCommand[], now: number, private readonly rescan = TERMINAL_RESCAN) {
    const byShell = new Map<string, ShellCommand[]>();
    for (const c of commands) byShell.set(c.shell.id, [...(byShell.get(c.shell.id) ?? []), c]);
    for (const cmds of byShell.values()) {
      const shell = cmds[0].shell;
      if (!shell.pid) continue;
      cmds.sort((a, b) => a.started - b.started);
      const starts = cmds.map((c) => c.started);
      const ends = cmds.map((c, i) => c.finished ?? (i + 1 < cmds.length ? cmds[i + 1].started : now));
      const key = `${shell.pid}|${shell.tty}`;
      this.instances.set(key, [...(this.instances.get(key) ?? []), { started: shell.started, starts, ends }]);
    }
    for (const runs of this.instances.values()) runs.sort((a, b) => a.started - b.started);
  }

  /** Is this polling event (tstart, tdone) part of a run zsh recorded? */
  covers(x: FlowEvent): boolean {
    const pid = x.shell || 0;
    if (!pid || !isTerminalKey(x.sid)) return false;     // which shell started it isn't known: polling stays
    const runs = this.instances.get(`${pid}|${x.sid.slice(TERM_PREFIX.length)}`);
    if (!runs) return false;
    const current = runs.filter((r) => r.started <= x.ts + POLL_SLACK);
    if (!current.length) return false;
    const { starts, ends } = current[current.length - 1];  // the instance of that pid running at the time
    const i = countUpTo(starts, x.ts + POLL_SLACK);
    for (let j = Math.max(0, i - 2); j < i; j++) {
      if (starts[j] - POLL_SLACK <= x.ts && x.ts <= ends[j] + this.rescan + POLL_SLACK) return true;
    }
    return false;
  }
}
