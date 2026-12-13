import { execFile } from "node:child_process";
import { join } from "node:path";
import { listSounds } from "../core/config/overrides";
import { SOUNDS_DIR } from "./settings/view";

/** Plays one of the system's notification sounds (only those, by name). False for any other name. */
export function playSound(name: unknown, soundsDir = SOUNDS_DIR): boolean {
  if (typeof name !== "string" || !listSounds(soundsDir).includes(name)) return false;
  execFile("/usr/bin/afplay", [join(soundsDir, `${name}.aiff`)], () => {});
  return true;
}
