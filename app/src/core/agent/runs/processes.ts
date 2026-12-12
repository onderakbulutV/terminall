// The processes a run started: listing what is below a process, telling whether one is alive, and signalling them.

/** What `ps -axo pid=,ppid=` printed, with its exit code; null when ps couldn't be run at all. */
export interface Listing {
  code: number;
  out: string;
}

/** The system's process table, injected so tests can stand in for it. */
export interface ProcessTable {
  /** Every process with its parent, from one ps listing. */
  list(): Promise<Listing | null>;
  /** Sends a signal, as process.kill does (a negative pid signals that process group). Throws when it can't. */
  kill(pid: number, signal: NodeJS.Signals | 0): void;
}

/** Only a real process id is ever signalled: kill(0) or kill(-0) would reach terminALL's own process group. */
const isPid = (pid: number): boolean => Number.isInteger(pid) && pid > 0;

/** Every process below `pid` (children, theirs, …), from one ps listing. Null when the processes couldn't be
 *  listed: that isn't the same as finding none. */
export async function descendants(table: ProcessTable, pid: number): Promise<number[] | null> {
  let listing: Listing | null;
  try {
    listing = await table.list();
  } catch {
    return null;
  }
  if (!listing || listing.code !== 0 || !listing.out.trim()) return null;
  return below(listing.out, pid);
}

/** The processes below `pid` in a ps listing ("pid ppid" per line). */
export function below(out: string, pid: number): number[] {
  const children = new Map<number, number[]>();
  for (const line of out.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
      const [child, parent] = [Number(parts[0]), Number(parts[1])];
      children.set(parent, [...(children.get(parent) ?? []), child]);
    }
  }
  const found: number[] = [];
  const todo = [pid];
  while (todo.length) {
    for (const child of children.get(todo.pop()!) ?? []) {
      found.push(child);
      todo.push(child);
    }
  }
  return found;
}

/** Whether a process is alive (one that can't be signalled counts as gone, as in Python). */
export function alive(table: ProcessTable, pid: number): boolean {
  if (!isPid(pid)) return false;
  try {
    table.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Whether a process of this process group is still alive. */
export function groupAlive(table: ProcessTable, group: number): boolean {
  if (!isPid(group)) return false;
  try {
    table.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
}

/** Signals the run's process group, then each process found below it (only those: a pid seen in the listing that
 *  ended meanwhile is skipped). */
export function signalAll(table: ProcessTable, group: number, pids: number[], signal: NodeJS.Signals): void {
  if (isPid(group)) {
    try {
      table.kill(-group, signal);
    } catch {
      // the group has ended already
    }
  }
  for (const pid of pids) {
    if (!isPid(pid)) continue;
    try {
      table.kill(pid, signal);
    } catch {
      // it has ended already
    }
  }
}
