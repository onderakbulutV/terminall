// Small file helpers shared by the settings, library, presets and tags files.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

export type Rename = (from: string, to: string) => void;

/** Writes `text` to `path` in one step: a temporary file in the same folder, then a rename, so a crash
 *  mid-write can't leave half a file. The temporary file is removed when anything fails. */
export function writeFileAtomic(path: string, text: string, rename: Rename = renameSync): void {
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true });
  const stem = basename(path).replace(/\.json$/, "");
  const tmp = join(folder, `.${stem}-${randomBytes(6).toString("hex")}.json`);
  try {
    writeFileSync(tmp, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    rename(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** JSON as Python's json.dump(indent=2) writes it, with a final newline. */
export const toJsonText = (data: unknown): string => JSON.stringify(data, null, 2) + "\n";

/** The text of a file; null when there is no file; an Error when it is there but can't be read. */
export function readText(path: string): string | null | Error {
  if (!existsSync(path)) return null;
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
}

/** A plain reason for a failed file operation ("No space left on device"), without Node's error code
 *  and path ("ENOSPC: no space left on device, rename '/x' -> '/y'"). */
export function errorReason(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  const m = /^[A-Z][A-Z0-9_]+: (.*?)(?:, \w+ '.*)?$/s.exec(message);
  const text = m ? m[1] : message;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
