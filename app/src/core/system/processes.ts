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
