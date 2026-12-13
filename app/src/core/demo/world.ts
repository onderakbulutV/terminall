// The demo's made-up world: a fresh temporary folder that stands in for the user's home, holding Claude Code's
// and Codex's files, the projects as git repositories and terminALL's own settings. Nothing outside it is read
// or written while the demo runs, and it is removed when the app quits (or, when the app was killed, by the
// next demo).
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeClaudeSessions } from "./claudeSessions";
import { writeCodexThread } from "./codexThread";
import { writeRepos } from "./repos";

/** Where the demo's files are (plain data, so it can be sent to the dashboard's thread). */
export interface DemoWorld {
  home: string;          // the temporary folder: the demo's home folder, removed at quit
  claudeDir: string;     // ~/.claude
  codexHome: string;     // ~/.codex
  configHome: string;    // ~/.config: terminALL's settings, library and tags go under it
  projects: string;      // ~/terminall-demo: the repositories the sessions work in
  rollout: string;       // the Codex session's rollout, which it appends to when its run ends
  started: number;       // seconds since the epoch
}

const PREFIX = "terminall-app-demo-";
const OWNER = "owner.pid";         // the pid of the app the folder belongs to

/** Writes a new demo world into a new folder inside `parent` (the system's temporary folder); `pid`: the app's. */
export function buildDemoWorld(parent: string, now: number, pid = process.pid): DemoWorld {
  // the real path: macOS's temporary folder sits behind a /var -> /private/var link, and paths are compared as text
  const home = realpathSync(mkdtempSync(join(parent, PREFIX)));
  writeFileSync(join(home, OWNER), String(pid));
  const projects = join(home, "terminall-demo");
  const world: DemoWorld = {
    home, claudeDir: join(home, ".claude"), codexHome: join(home, ".codex"), configHome: join(home, ".config"),
    projects, rollout: "", started: now,
  };
  try {
    writeRepos(projects, join(home, "remotes"), now);
    writeClaudeSessions(world.claudeDir, projects, now);
    world.rollout = writeCodexThread(world.codexHome, now, join(projects, "acme-api"));
  } catch (error) {
    removeDemoWorld(world);
    throw error;
  }
  return world;
}

/** Deletes the demo folders in `parent` left by an app that no longer runs (one killed before it could). */
export function removeStaleWorlds(parent: string, running: (pid: number) => boolean = isRunning): void {
  for (const name of listDir(parent)) {
    if (!name.startsWith(PREFIX)) continue;
    const pid = Number(readText(join(parent, name, OWNER)));
    if (!(pid > 0 && running(pid))) rmSync(join(parent, name), { recursive: true, force: true });
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code === "EPERM";     // it runs, as another user
  }
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function readText(path: string): string {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "";
  }
}

/** Deletes the demo's folder (nothing happens when it is already gone). */
export function removeDemoWorld(world: DemoWorld): void {
  rmSync(world.home, { recursive: true, force: true });
}
