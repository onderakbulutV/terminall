// A watchdog per run: a tiny process whose parent is terminALL. If terminALL ends without stopping its runs (it
// crashed, or was killed), the watchdog is handed to launchd and ends the run's whole process tree, so no agent
// works on where nobody sees what it asks. It ends by itself once the run has.

/** The watchdog's own program for /bin/sh, given the run's pid and terminALL's. A shell script, as the packaged app
 *  can't run as plain Node: another program could then run its own code as terminALL. */
export const WATCHDOG = `
run=$1 parent=$2
alive() { kill -0 "$1" 2>/dev/null; }
tree() {
  /bin/ps -axo pid=,ppid= | /usr/bin/awk -v root="$1" '
    { kids[$2] = kids[$2] " " $1 }
    END { n = split(kids[root], todo, " "); for (i = 1; i <= n; i++) { print todo[i]; m = split(kids[todo[i]], more, " "); for (j = 1; j <= m; j++) todo[++n] = more[j] } }'
}
[ "$run" -gt 1 ] 2>/dev/null || exit 0
while alive "$run"; do
  now=$(/bin/ps -o ppid= -p $$ | /usr/bin/tr -d ' ')
  if [ -n "$now" ] && [ "$now" != "$parent" ]; then
    pids="$run $(tree "$run")"
    for pid in $pids; do kill -TERM "$pid" 2>/dev/null; done
    /bin/sleep 3
    for pid in $pids; do kill -KILL "$pid" 2>/dev/null; done
    exit 0
  fi
  /bin/sleep 2
done
`;

/** Starts a process running `source` with `pid` as its first argument, in a session of its own. */
export type WatchdogLauncher = (source: string, pid: number) => void;

/** Starts the watchdog for a run's process. Best effort: a run starts without one. */
export function watch(pid: number, launch: WatchdogLauncher): void {
  try {
    launch(WATCHDOG, pid);
  } catch {
    // no watchdog: the run still starts
  }
}
