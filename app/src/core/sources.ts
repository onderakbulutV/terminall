// Where the dashboard's thread reads from: this Mac (the user's folders, ps and lsof), or the demo's world.
import { grokHome } from "./grok/store";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexHome } from "./codex/codexHome";
import { demoSources } from "./demo/sources";
import type { DemoWorld } from "./demo/world";
import {
  processTable, sharedProcessTable, ttyProcessTable, workingDirs, type ProcessTable, type TtyProcessTable, type WorkingDirs,
} from "./system/processes";

export interface Sources {
  home: string;
  claudeDir: string;
  codexHome: string;
  grokHome: string;
  processes: ProcessTable;
  ttyProcesses: TtyProcessTable;
  workingDirs: WorkingDirs;
  /** What a session's terminal shows when the source itself knows (the demo's); undefined: ask the app. */
  screen: (tty: string) => string | undefined;
  /** Called on every refresh (the demo's sessions move on). */
  tick: (now: number) => void;
}

/** The user's own sessions on this Mac. */
export function liveSources(env: Record<string, string | undefined>, home: string): Sources {
  return {
    home, claudeDir: join(home, ".claude"), codexHome: codexHome(env, home), grokHome: grokHome(env, home),
    processes: sharedProcessTable(processTable), ttyProcesses: ttyProcessTable, workingDirs,
    screen: () => undefined, tick: () => {},
  };
}

/** The demo's world when there is one, else this Mac. */
export function sourcesFor(demo: DemoWorld | null | undefined): Sources {
  return demo ? demoSources(demo, processTable) : liveSources(process.env, homedir());
}
