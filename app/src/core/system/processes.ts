import { execFileSync } from "node:child_process";

export interface ProcessInfo {
  tty: string;       // "ttys004"; "??" when the process has no terminal
  command: string;   // its command name ("claude", "node")
}

/** pid -> its tty and command name, for the pids still running. */
export type ProcessTable = (pids: number[]) => Map<number, ProcessInfo>;

/** Reads `ps -o pid=,tty=,comm=` output. */
export function parsePs(out: string): Map<number, ProcessInfo> {
  const table = new Map<number, ProcessInfo>();
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (m) table.set(Number(m[1]), { tty: m[2], command: m[3] });
  }
  return table;
}

/** Asks `ps` about the pids (an empty table when it fails). */
export const processTable: ProcessTable = (pids) => {
  if (!pids.length) return new Map();
  try {
    const out = execFileSync("ps", ["-o", "pid=,tty=,comm=", "-p", pids.join(",")], { encoding: "utf8", timeout: 3000 });
    return parsePs(out);
  } catch (error) {
    // ps exits with 1 when some pids are gone; what it printed for the others still counts
    const out = (error as { stdout?: unknown }).stdout;
    return typeof out === "string" ? parsePs(out) : new Map();
  }
};

/** One `ps` for everyone who asks within `freshMs` of each other: on each refresh the Claude sessions and the app's
 *  terminals both ask about their pids, and `ps` takes about 15 ms each time. A call after that time, or for a pid
 *  it wasn't asked about, asks again, for those pids and every pid asked about before that is still running. */
export function sharedProcessTable(table: ProcessTable, clock: () => number = Date.now, freshMs = 500): ProcessTable {
  let last = new Map<number, ProcessInfo>();
  let asked = new Set<number>();
  let at = -Infinity;
  const pick = (pids: number[]) => new Map(pids.filter((p) => last.has(p)).map((p) => [p, last.get(p)!] as const));
  return (pids) => {
    if (!pids.length) return new Map();
    if (clock() - at < freshMs && pids.every((p) => asked.has(p))) return pick(pids);
    // the pids asked about before and still running, so the next caller on this refresh is answered too
    const ask = new Set([...pids, ...[...asked].filter((p) => last.has(p))]);
    last = table([...ask]);
    asked = ask;
    at = clock();
    return pick(pids);
  };
}

/** A process attached to a terminal, from `ps -ax`. */
export interface TtyProcess {
  pid: number;
  ppid: number;
  pgid: number;
  tpgid: number;     // the terminal's foreground process group
  sec: number;       // seconds since it started
  args: string;      // its full command line
  name: string;      // the program's name ("codex", "zsh")
}

/** Every process attached to a tty, grouped by tty. */
export type TtyProcessTable = () => Map<string, TtyProcess[]>;

/** pid -> its current working folder, for the pids still running. */
export type WorkingDirs = (pids: number[]) => Map<number, string>;

/** Seconds in ps's elapsed time ("[[dd-]hh:]mm:ss"); 0 when it isn't that shape. */
export function parseEtime(value: string): number {
  const m = /^(?:(\d+)-)?(\d+(?::\d+){0,2})$/.exec(value.trim());
  if (!m) return 0;
  const parts = m[2].split(":").map(Number);
  while (parts.length < 3) parts.unshift(0);
  return Number(m[1] ?? 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** Reads `ps -ax -o pid=,ppid=,pgid=,tpgid=,etime=,tty=,args=` output, keeping the processes on a tty. */
export function parseTtyPs(out: string): Map<string, TtyProcess[]> {
  const byTty = new Map<string, TtyProcess[]>();
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\S+)\s+(\S.*)$/.exec(line);
    if (!m || !m[6].startsWith("tty")) continue;
    const args = m[7];
    const program = args.split(/\s+/)[0] ?? "";
    const name = program.slice(program.lastIndexOf("/") + 1).replace(/^-+/, "");
    const list = byTty.get(m[6]) ?? [];
    list.push({ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), tpgid: Number(m[4]), sec: parseEtime(m[5]), args, name });
    byTty.set(m[6], list);
  }
  return byTty;
}

/** Asks `ps` for every process on a tty (an empty table when it fails). */
export const ttyProcessTable: TtyProcessTable = () => {
  try {
    const out = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,pgid=,tpgid=,etime=,tty=,args="],
      { encoding: "utf8", timeout: 4000, maxBuffer: 32 * 1024 * 1024 });
    return parseTtyPs(out);
  } catch {
    return new Map();
  }
};

/** Reads `lsof -a -d cwd -Fn` output: "p<pid>" lines, each followed by "n<folder>". */
export function parseLsofCwd(out: string): Map<number, string> {
  const dirs = new Map<number, string>();
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("n") && pid) dirs.set(pid, line.slice(1));
  }
  return dirs;
}

/** Asks `lsof` for the working folders of the pids (an empty table when it fails). */
export const workingDirs: WorkingDirs = (pids) => {
  if (!pids.length) return new Map();
  try {
    const out = execFileSync("lsof", ["-a", "-d", "cwd", "-Fn", "-p", pids.join(",")], { encoding: "utf8", timeout: 4000 });
    return parseLsofCwd(out);
  } catch (error) {
    // lsof exits with 1 when some pids are gone; what it printed for the others still counts
    const out = (error as { stdout?: unknown }).stdout;
    return typeof out === "string" ? parseLsofCwd(out) : new Map();
  }
};
