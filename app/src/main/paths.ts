import { join } from "node:path";
import { app } from "electron";
import type { DemoWorld } from "../core/demo/world";

/** Where terminALL's own files go (settings, tags, library, General Agent Chat's cards): the demo keeps its own.
 *  Until this app replaces the Python one, it keeps them apart from the Python app's ~/.config/terminall, so the two
 *  never save the same cards or supervise the same agents (TERMINALL_CONFIG_HOME moves them, for tests). */
export function configHomeFor(demo: DemoWorld | null): string {
  return demo ? demo.configHome : (process.env.TERMINALL_CONFIG_HOME || join(app.getPath("userData"), "config"));
}
