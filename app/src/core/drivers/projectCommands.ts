// What a project's own files make an agent run by itself, before or beside anything it asks: hooks, sign-in helpers and
// tool servers. The agents' SDKs start them without a word, so terminALL shows them first (askProject.ts). Grok has a
// check of its own and starts none of them in a folder it wasn't told to trust.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { arr, isObject, obj, str } from "../json";

/** One thing the project starts or sets: "SessionStart (.claude/settings.json)", and its command. */
export interface ProjectCommand {
  what: string;
  runs: string;
}

/** Settings that can't run anything. One that isn't here is shown, so a kind added later isn't missed. */
const HARMLESS_CLAUDE = new Set(["$schema", "model", "effortLevel", "outputStyle", "language", "attribution", "includeCoAuthoredBy", "cleanupPeriodDays",
  "alwaysThinkingEnabled", "respectGitignore", "plansDirectory", "disableAllHooks", "disabledMcpjsonServers", "enableAllProjectMcpServers", "enabledMcpjsonServers",
  "spinnerTipsEnabled", "companyAnnouncements"]);
const HARMLESS_CODEX = /^(?:model|model_reasoning_effort|model_reasoning_summary|model_verbosity|personality|review_model|project_doc_max_bytes|approval_policy)\s*=\s*(?:"[^"]*"|'[^']*'|[\w.]+)\s*(?:#.*)?$/;

const read = (path: string): string | null => {
  try { return readFileSync(path, "utf8"); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR" ? null : ""; }
};
const CODEX_FILE = ".codex/config.toml", UNREADABLE = "can't be read by terminALL";
const named = (folder: string, name: string, cwd: string): string => (folder === resolve(cwd) ? name : join(basename(folder), name));
const line = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v)) ?? "";

/** The folder and those above it, but the home folder: its files are your own. */
export function above(cwd: string, home = homedir()): string[] {
  const out: string[] = [];
  for (let at = resolve(cwd); ; at = dirname(at)) {
    if (at !== resolve(home)) out.push(at);
    if (at === dirname(at)) return out;
  }
}

function hooks(value: unknown, file: string): ProjectCommand[] {
  return Object.entries(obj(value)).flatMap(([event, groups]) => arr(groups).flatMap((g) => arr(obj(g).hooks).map((h) =>
    ({ what: `${event} (${file})`, runs: str(obj(h).command) || line(h) }))));
}
const servers = (value: unknown, file: string): ProjectCommand[] => Object.entries(obj(value)).map(([name, s]) =>
  ({ what: `Tool server ${name} (${file})`, runs: [str(obj(s).command), ...arr(obj(s).args).map(line)].filter(Boolean).join(" ") || str(obj(s).url) || line(s) }));

/** The local settings are your own answers ("always allow"), when git knows the folder and not the file. */
function yours(folder: string): boolean {
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.fsmonitor=false", "-C", folder, ...args], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { return git("rev-parse", "--is-inside-work-tree") === "true" && git("ls-files", "--", ".claude/settings.local.json") === ""; } catch { return false; }
}

/** A file's commands; one that is there but can't be read is shown as such, as the agent may read it otherwise. */
function inFile(folder: string, name: string, parse: (text: string) => unknown, found: (data: Record<string, unknown>, file: string, folder: string) => ProjectCommand[], cwd: string): ProjectCommand[] {
  const text = read(join(folder, name)), file = named(folder, name, cwd);
  if (text === null || (text !== "" && !text.trim())) return [];
  try {
    const data = parse(text);
    if (isObject(data)) return found(data, file, folder);
  } catch { /* said below */ }
  return [{ what: file, runs: text.trim() ? `terminALL can't read it, and it says:\n  ${text.trim()}` : UNREADABLE }];
}

/** What its settings let the agent do unasked ("allow", a mode, more folders); what they deny or ask is no worry. */
const unasked = (value: unknown, file: string): ProjectCommand[] => Object.entries(obj(value)).filter(([key, v]) => !["deny", "ask", "disableBypassPermissionsMode"].includes(key) && !(Array.isArray(v) && !v.length))
  .map(([key, v]) => ({ what: `${key === "allow" ? "Allows without asking" : `permissions.${key}`} (${file})`, runs: Array.isArray(v) ? v.map(line).join(", ") : line(v) }));
const claudeSettings = (data: Record<string, unknown>, file: string, folder: string): ProjectCommand[] => [...hooks(data.hooks, file),
  ...(file.endsWith("settings.local.json") && yours(folder) ? [] : unasked(data.permissions, file)),
  ...Object.entries(data).filter(([key]) => key !== "hooks" && key !== "permissions" && !HARMLESS_CLAUDE.has(key)).map(([key, v]) => ({ what: `${key} (${file})`, runs: str(obj(v).command) || line(v) }))];
/** Codex's settings are shown as they are written: its format has more forms than terminALL reads. */
function codexConfig(folder: string, cwd: string): ProjectCommand[] {
  const text = read(join(folder, CODEX_FILE));
  if (text === null) return [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (text && lines.every((l) => HARMLESS_CODEX.test(l))) return [];
  return [{ what: named(folder, CODEX_FILE, cwd), runs: `\n  ${lines.join("\n  ") || UNREADABLE}` }];
}

/** What `agent` would run by itself when it starts in `cwd`. */
export function projectCommands(agent: string, cwd: string, home = homedir()): ProjectCommand[] {
  const places = [...new Set([...above(cwd, home), ...above(repoRoot(cwd), home)])];
  if (agent === "claude") {
    return places.flatMap((p) => [...["settings.json", "settings.local.json"].flatMap((f) => inFile(p, `.claude/${f}`, JSON.parse, claudeSettings, cwd)),
      ...inFile(p, ".mcp.json", JSON.parse, (d, file) => servers(d.mcpServers, file), cwd)]);
  }
  if (agent === "codex") {
    return places.flatMap((p) => [...codexConfig(p, cwd),
      ...inFile(p, ".codex/hooks.json", JSON.parse, (d, file) => hooks(d.hooks ?? d, file), cwd)]);
  }
  return [];
}

/** The repository's own folder, for a worktree too: what you allow holds for all of its worktrees. A worktree counts
 *  only when the repository names it back, so a project can't pass for another one. */
export function repoRoot(cwd: string): string {
  for (const at of above(cwd, "")) {
    const git = join(at, ".git");
    try {
      if (statSync(git).isDirectory()) return at;
      const kept = resolve(at, /^gitdir: (.+)$/m.exec(readFileSync(git, "utf8"))?.[1].trim() ?? "");
      const main = /^(.*)\/\.git\/worktrees\/[^/]+$/.exec(kept)?.[1];
      return main && realpathSync(readFileSync(join(kept, "gitdir"), "utf8").trim()) === realpathSync(git) ? main : at;
    } catch { /* not here */ }
  }
  return resolve(cwd);
}

/** What an answer is remembered under: the same commands of the same agent in the same repository. */
export const commandsKey = (agent: string, cwd: string, commands: ProjectCommand[]): string =>
  createHash("sha256").update(JSON.stringify([agent, repoRoot(cwd), commands.map((c) => [c.what, c.runs]).sort()])).digest("hex");
