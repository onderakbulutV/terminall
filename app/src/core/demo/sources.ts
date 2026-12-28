// The demo's processes and screens: its sessions' made-up pids count as running, each on its own tty, and two
// of them show something on screen (the docs-site question, Codex's input box). ps and lsof are never asked
// about the user's own sessions.
import { join } from "node:path";
import type { Sources } from "../sources";
import type { ProcessInfo, ProcessTable, TtyProcess } from "../system/processes";
import { CLAUDE_SESSIONS } from "./claudeSessions";
import { CODEX_FINISHES_AFTER, CODEX_PID, CODEX_TTY, CODEX_UPTIME, finishCodexTurn } from "./codexThread";
import { CODEX_SCREEN, DEMO_QUESTION } from "./texts";
import type { DemoWorld } from "./world";

const SCREENS: Record<string, string> = { ttys002: DEMO_QUESTION, [CODEX_TTY]: CODEX_SCREEN };

/** `appShells`: asks about the pids the demo doesn't know (the app's own terminals), so they still link to their
 *  tabs. `clock`: now, in seconds. */
export function demoSources(world: DemoWorld, appShells: ProcessTable,
  clock: () => number = () => Date.now() / 1000): Sources {
  const claude = new Map<number, ProcessInfo>(CLAUDE_SESSIONS.map((s) => [s.pid, { tty: s.tty, command: "claude" }]));
  const demoTtys = new Set([...CLAUDE_SESSIONS.map((s) => s.tty), CODEX_TTY]);
  let codexDone = false;
  return {
    home: world.home,
    claudeDir: world.claudeDir,
    codexHome: world.codexHome,
    grokHome: join(world.home, ".grok"),
    processes: (pids) => {
      const table = appShells(pids.filter((pid) => !claude.has(pid)));
      // an app terminal on a tty the demo uses is left out, so no demo row links to a real shell
      for (const [pid, info] of table) if (demoTtys.has(info.tty)) table.delete(pid);
      for (const pid of pids) if (claude.has(pid)) table.set(pid, claude.get(pid)!);
      return table;
    },
    ttyProcesses: () => {
      const sec = Math.max(0, Math.round(clock() - (world.started - CODEX_UPTIME)));
      const codex: TtyProcess = { pid: CODEX_PID, ppid: 1, pgid: CODEX_PID, tpgid: CODEX_PID, sec, args: "codex", name: "codex" };
      return new Map([[CODEX_TTY, [codex]]]);
    },
    workingDirs: (pids) => new Map(pids.includes(CODEX_PID) ? [[CODEX_PID, join(world.projects, "acme-api")]] : []),
    screen: (tty) => SCREENS[tty],
    tick: (now) => {
      // the Codex session finishes its run after a while, so it can take a task
      if (codexDone || now - world.started < CODEX_FINISHES_AFTER) return;
      codexDone = true;
      finishCodexTurn(world.rollout, now);
    },
  };
}
