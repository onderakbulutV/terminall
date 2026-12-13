// Demo mode in the main process: builds the made-up world at startup and removes it however the app ends
// (quit, restart, or a signal from the terminal that started it).
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import { isDemo } from "../core/demo/switch";
import { buildDemoWorld, removeDemoWorld, removeStaleWorlds, type DemoWorld } from "../core/demo/world";

/** The demo's world when demo mode is on (`--demo` or TERMINALL_DEMO=1), else null. */
export function startDemo(argv: readonly string[], env: Record<string, string | undefined>): DemoWorld | null {
  if (!isDemo(argv, env)) return null;
  removeStaleWorlds(tmpdir());                  // a demo killed before it could remove its own
  const world = buildDemoWorld(tmpdir(), Date.now() / 1000);
  // the window's own storage, apart from the real app's (not in the demo's folder: Chromium writes it after quit)
  app.setPath("userData", join(app.getPath("appData"), "terminALL Demo"));
  const remove = () => removeDemoWorld(world);
  app.on("will-quit", remove);                 // also on one SIGINT or SIGTERM: Electron quits gracefully then
  process.on("exit", remove);                  // app.exit() (a restart) skips will-quit
  return world;
}
