// A watchdog per run: a tiny process whose parent is terminALL. If terminALL ends without stopping its runs (it
// crashed, or was killed), the watchdog is handed to launchd and ends the run's whole process tree, so no agent
// works on where nobody sees what it asks. It ends by itself once the run has.

/** The watchdog's own program (plain Node, run with `-e`; its last argument is the run's pid). */
export const WATCHDOG = `
const { execFileSync } = require("child_process");
const run = Number(process.argv[process.argv.length - 1]);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function tree(pid) {
  let out = "";
  try { out = execFileSync("/bin/ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }); } catch {}
  const kids = new Map();
  for (const line of out.split("\\n")) {
    const p = line.trim().split(/\\s+/);
    if (p.length === 2) kids.set(Number(p[1]), [...(kids.get(Number(p[1])) || []), Number(p[0])]);
  }
  const found = [], todo = [pid];
  while (todo.length) for (const c of kids.get(todo.pop()) || []) { found.push(c); todo.push(c); }
  return found;
}
const end = (pids, sig) => { for (const pid of pids) { try { process.kill(pid, sig); } catch {} } };
const parent = process.ppid;
function look() {
  if (!(run > 0) || !alive(run)) return;
  if (process.ppid !== parent) {
    const pids = [run, ...tree(run)];
    end(pids, "SIGTERM");
    setTimeout(() => end(pids.filter(alive), "SIGKILL"), 3000);
    return;
  }
  setTimeout(look, 2000);
}
look();
`;

/** Starts a process running `source` with `pid` as its last argument, in a session of its own. */
export type WatchdogLauncher = (source: string, pid: number) => void;

/** Starts the watchdog for a run's process. Best effort: a run starts without one. */
export function watch(pid: number, launch: WatchdogLauncher): void {
  try {
    launch(WATCHDOG, pid);
  } catch {
    // no watchdog: the run still starts
  }
}
