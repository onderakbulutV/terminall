// Which copy of an agent's CLI terminALL runs: the one it ships, or the user's own when that one is newer, so new
// models arrive with the CLI's own updates. Nothing is run to find out: a native install keeps its version in its
// real path. A copy whose version can't be told that way, a script, or another major version is left alone.
import { closeSync, openSync, readSync, realpathSync } from "node:fs";
import { compareVersions, versionIn } from "@shared/versions";
import { findClis } from "./cli";

export interface ShippedCli {
  path: string;
  version: string;
}

const NATIVE = new Set(["cffaedfe", "cafebabe"]);          // Mach-O, for one processor or several

function isNative(path: string): boolean {
  let file: number | null = null;
  try {
    file = openSync(path, "r");
    const head = Buffer.alloc(4);
    readSync(file, head, 0, 4, 0);
    return NATIVE.has(head.toString("hex"));
  } catch {
    return false;
  } finally {
    if (file !== null) closeSync(file);
  }
}

/** The version a real path names: a folder or file that starts with it ("…/versions/2.1.358/claude"). */
export function pathVersion(path: string): string {
  const named = path.split("/").filter((part) => /^\d+\.\d+\.\d+(?![\d.])/.test(part));
  return versionIn(named.at(-1) ?? "");
}

const major = (version: string): string => version.split(".")[0];

/** A copy's version, "" when it can't be told or it isn't a native executable. */
function versionOf(copy: string): string {
  try {
    const real = realpathSync(copy);
    return isNative(real) ? pathVersion(real) : "";
  } catch {
    return "";
  }
}

/** The executable to run: the user's newest copy while it is newer than the shipped one. It is given as found, not as
 *  its real path, so it keeps working after the CLI updates itself. */
export function newerCli(name: string, shipped: ShippedCli, path: string, home: string): string {
  let best = { path: shipped.path, version: versionIn(shipped.version) };
  if (!best.version) return shipped.path;
  for (const copy of findClis(name, path, home)) {
    const version = versionOf(copy);
    if (version && major(version) === major(best.version) && compareVersions(version, best.version) > 0) best = { path: copy, version };
  }
  return best.path;
}
