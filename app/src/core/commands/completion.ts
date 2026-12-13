// Tab completion for the command field: command names, then folders for /create. Candidates are whole
// lines, so the field can simply be replaced by the chosen one. Folder names are completed shell-style:
// spaces are escaped with a backslash so the command still parses.
import { readdirSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { expandHome } from "../library/preset";
import { COMMANDS } from "./parse";

const CREATE = /^(\/create\s+(?:terminal-session|claude-session|codex-session)\s+)(.*)$/i;
const MAX_CANDIDATES = 50;

/** Every full line `text` can be completed to (sorted; empty when there is nothing to add). Folders are
 *  read from `cwd`, and "~" is `home`. */
export function complete(text: string, cwd: string, home: string): string[] {
  const line = text.startsWith("/") ? text : "/" + text;
  const m = CREATE.exec(line);
  if (m) return completeFolder(m[1], m[2], cwd, home);
  return COMMANDS.filter((c) => c.toLowerCase().startsWith(line.toLowerCase()) && c !== line);
}

/** The longest start all candidates share. */
export function commonPrefix(candidates: string[]): string {
  if (!candidates.length) return "";
  let prefix = candidates[0];
  for (const c of candidates) while (!c.startsWith(prefix)) prefix = prefix.slice(0, -1);
  return prefix;
}

/** What the suggestion list shows: the command, or just the folder's own name. */
export function displayName(candidate: string): string {
  const m = CREATE.exec(candidate);
  if (!m || !m[2]) return candidate;
  const path = m[2].replace(/\\ /g, " ").replace(/\/+$/, "");
  return path.slice(path.lastIndexOf("/") + 1) + "/";
}

function completeFolder(head: string, arg: string, cwd: string, home: string): string[] {
  if (arg.includes("--name") || ` ${arg} `.includes(" -n ")) return [];        // past the folder argument
  const typed = arg.replace(/\\ /g, " ");
  const slash = typed.lastIndexOf("/");
  const baseTyped = slash < 0 ? "" : typed.slice(0, slash + 1).replace(/(?<=.)\/+$/, "");
  const prefix = typed.slice(slash + 1);
  const base = baseTyped ? expandHome(baseTyped, home) : "";
  const search = isAbsolute(base) ? base : join(cwd, base);
  const names = folders(search).filter((n) => n.startsWith(prefix) && (prefix.startsWith(".") || !n.startsWith(".")));
  return names.sort().slice(0, MAX_CANDIDATES).map((name) => {
    const path = !baseTyped ? name : baseTyped.endsWith("/") ? baseTyped + name : `${baseTyped}/${name}`;
    return head + path.replace(/ /g, "\\ ") + "/";
  });
}

/** The folders in `dir` (links to folders count); none when it can't be read. */
function folders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(join(dir, e.name))))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
