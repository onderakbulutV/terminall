// The user's own copy of an agent's CLI, when terminALL can run it. Nothing is run to find out: a native install names
// its version in its real path, and an npm one in its package.json. A copy whose version can't be told that way, one
// older than terminALL needs, or of another major version is left alone.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { PackagedAgent } from "@shared/agents";
import { compareVersions, versionIn } from "@shared/versions";
import { findClis, isExecutable } from "./cli";

export interface OwnCli {
  path: string;
  version: string;
}

const NATIVE = new Set(["cffaedfe", "cafebabe"]);          // Mach-O, for one processor or several

/** Each CLI's npm package, and its executable in the package it brings for this Mac. */
const NPM: Record<PackagedAgent, { name: string; native: string[] }> = {
  claude: { name: "@anthropic-ai/claude-code", native: ["claude-code-darwin-arm64", "claude"] },
  codex: { name: "@openai/codex", native: ["codex-darwin-arm64", "vendor", "aarch64-apple-darwin", "bin", "codex"] },
};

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

/** The CLI's npm package a file is in, with its version, or null. */
function packageOf(agent: PackagedAgent, file: string): { dir: string; version: string } | null {
  let dir = dirname(file);
  for (let up = 0; up < 3; up++, dir = dirname(dir)) {
    try {
      const about = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown; version?: unknown };
      return about.name === NPM[agent].name && typeof about.version === "string" ? { dir, version: versionIn(about.version) } : null;
    } catch { /* not in this folder */ }
  }
  return null;
}

/** What a command on this Mac runs, "" for its version when it can't be told. */
function readCopy(agent: PackagedAgent, command: string): OwnCli | null {
  let real: string;
  try {
    real = realpathSync(command);
  } catch {
    return null;
  }
  const inside = packageOf(agent, real);
  if (isNative(real)) return { path: command, version: inside?.version ?? pathVersion(real) };
  if (!inside) return null;
  // npm's command is a script that starts the executable of the package beside it or inside it
  const [platform, ...rest] = NPM[agent].native;
  const scope = NPM[agent].name.split("/")[0];
  const found = [join(inside.dir, "node_modules", scope, platform, ...rest), join(dirname(inside.dir), platform, ...rest)]
    .find((path) => isExecutable(path) && isNative(path));
  return found ? { path: found, version: inside.version } : null;
}

/** Folders npm, Bun and Claude Code's local install put commands in: an app opened from Finder has a short PATH. */
function moreDirs(home: string): string[] {
  const nvm = join(home, ".nvm", "versions", "node");
  let nodes: string[] = [];
  try {
    nodes = existsSync(nvm) ? readdirSync(nvm).sort((a, b) => compareVersions(versionIn(b), versionIn(a))) : [];
  } catch { /* unreadable: left out */ }
  return [...[".claude/local", ".npm-global/bin", ".bun/bin"].map((dir) => join(home, dir)), ...nodes.map((node) => join(nvm, node, "bin"))];
}

const major = (version: string): string => version.split(".")[0];

/** The user's newest copy that is at least `least` and of its major version, and the newest one that is too old.
 *  A native copy is given as found, not as its real path, so it keeps working after the CLI updates itself. */
export function ownCli(agent: PackagedAgent, least: string, path: string, home: string): { found: OwnCli | null; tooOld: string } {
  let found: OwnCli | null = null;
  let tooOld = "";
  for (const command of findClis(agent, [path, ...moreDirs(home)].join(":"), home)) {
    const copy = readCopy(agent, command);
    if (!copy?.version) continue;
    if (compareVersions(copy.version, least) < 0) {
      if (!tooOld || compareVersions(copy.version, tooOld) > 0) tooOld = copy.version;
    } else if (major(copy.version) === major(least) && (!found || compareVersions(copy.version, found.version) > 0)) {
      found = copy;
    }
  }
  return { found, tooOld: found ? "" : tooOld };
}
