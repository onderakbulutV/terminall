// The command line's one-off jobs in the main process: `terminALL --report [today|YYYY-MM-DD] [--project NAME]` and
// `terminALL --json [--all]` print to stdout and quit, with no window, dashboard thread or terminal. Packaged, run it
// as `terminALL.app/Contents/MacOS/terminALL --report`; with --demo it reads the demo's made-up world.
import { homedir } from "node:os";
import { app } from "electron";
import type { OneOff } from "../core/cli/args";
import { runOneOff } from "../core/cli/oneOff";
import { removeDemoWorld, type DemoWorld } from "../core/demo/world";
import { liveSources, sourcesFor } from "../core/sources";
import { agentPaths } from "./agentIpc";
import { startDemo } from "./demo";
import { configHomeFor } from "./paths";
import { settingsPaths, SettingsStore } from "./settings/store";

/** Prints the job's output and quits with its exit code, once both streams have taken everything. */
export function runOneOffCommand(job: OneOff): void {
  app.dock?.hide();
  let printed;
  let demo: DemoWorld | null = null;
  try {
    demo = startDemo(process.argv, process.env);
    const home = demo?.home ?? homedir();
    const settings = new SettingsStore(settingsPaths(home, configHomeFor(demo)));
    printed = runOneOff(job, {
      sources: demo ? sourcesFor(demo) : liveSources(process.env, home),
      settings: settings.core(), prices: settings.prices(),
      inboxPath: agentPaths(settings.paths.window).inboxPath, now: Date.now() / 1000,
    });
  } catch (error) {
    printed = { out: "", err: `terminall: ${error instanceof Error ? error.message : String(error)}\n`, code: 1 };
  }
  if (demo) removeDemoWorld(demo);                 // app.exit() skips the demo's own clean-up at quit
  const { out, err, code } = printed;
  process.stderr.write(err, () => process.stdout.write(out, () => app.exit(code)));
}
