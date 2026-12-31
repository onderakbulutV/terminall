// Auto mode's safety check: which of a background run's requests an agent in auto mode may allow by itself, and
// which it leaves for you. No UI and no side effects: it only reads the request.
//
// A request is left for you when it could do harm that is hard to undo or reaches beyond the project: deleting
// files outside the project and the temporary folder (safetyDeletes.ts), discarding work or rewriting git history,
// pushing or publishing, acting on GitHub, running as another user, acting on the system or on other processes,
// running a script straight from the internet, touching secrets or your shell's setup, or writing outside the
// project and the temporary folder. A tool the check doesn't know is left for you too. Everything else (building, testing, reading, editing
// files inside the project) is allowed.
//
// The check reads the command as text. It can't see inside a script the command runs, so it is a guard against the
// usual ways to do damage, not a sandbox: safetyReach.ts holds what reads secrets, sends something out or runs a
// download, and runs/fence.ts keeps Claude Code's commands in while a step works without you.
import { CAPPED, type Checked } from "./runs/approvals";
import { splitLines, strip } from "./runs/lines";
import { deletions } from "./safetyDeletes";
import { expandUser, join, type PathEnv } from "./safetyPaths";
import { PROJECT_COMMANDS } from "../drivers/askProject";
import { changesAgent, commandReach, readingReach } from "./safetyReach";
import { pythonRegex } from "./safetyRegex";

/** A command's text, and why it is left for you. Read case-sensitively (`git branch -D` is not `-d`), except SQL.
 *  The patterns are written in Python's syntax (safetyRegex.ts reads them as Python does), as terminALL's Python app had
 *  them; the first three hold a deletion only when it reaches beyond the project or the temporary folder. */
export const COMMAND_RULES: readonly [RegExp, string][] = ([
  [String.raw`(^|[;&|(]\s*|\bxargs\s+(-\S+\s+)*|\b(ba|z|da|k)?sh\s+(-[A-Za-z]+\s+)*-[A-Za-z]*c[A-Za-z]*\s+["']?)rm(\s|$)`, "deletes files"],
  [String.raw`\b(rmdir|unlink)\b`, "deletes files"],
  [String.raw`\bfind\b.*\s-delete\b`, "deletes files"],
  [String.raw`\b(shred|srm)\b`, "deletes files"],
  [String.raw`\bgit\s+rm\b`, "deletes files"],
  [String.raw`\bgit\s+clean\b.*\s-\S*f`, "deletes files git doesn't track"],
  [String.raw`\bgit\s+push\b`, "pushes to a remote"],
  [String.raw`\bgit\s+reset\b.*--hard`, "discards uncommitted work"],
  [String.raw`\bgit\s+(checkout|restore)\b.*(\s--(\s|$)|\s\.(\s|$)|\s-f\b|--force)`, "discards uncommitted work"],
  [String.raw`\bgit\s+branch\b.*\s-\S*D`, "deletes a branch"],
  [String.raw`\bgit\s+(rebase|filter-branch|filter-repo)\b|\bgit\s+commit\b.*--amend`, "rewrites git history"],
  [String.raw`\bgit\s+(stash\s+(drop|clear)|tag\s+-d|update-ref\s+-d|reflog\s+(expire|delete))\b`, "throws away git data"],
  [String.raw`\b(npm|pnpm|yarn|poetry|flit|cargo|gem|twine|docker)\s+(publish|upload|push)\b`, "publishes a package"],
  [String.raw`\bgh\s+(pr\s+(merge|close|create|ready|review|comment|edit|reopen)|release\s+(create|delete|upload|edit)|repo\s+(create|delete|edit|rename)|` +
    String.raw`issue\s+(close|delete)|secret\b|api\b.*-X\s*(POST|PUT|PATCH|DELETE))`, "changes something on GitHub"],
  [String.raw`(^|[;&|(]\s*)(sudo|su|doas)\b`, "runs as another user"],
  [String.raw`\bchmod\s+(-\S*R|.*\b[0-7]?777\b)|\bchown\b`, "changes permissions"],
  [String.raw`(^|[;&|(]\s*)(shutdown|reboot|halt|launchctl|diskutil|mkfs\S*|dd|csrutil|spctl|systemsetup)\b`, "acts on the system"],
  [String.raw`(^|[;&|(]\s*)(kill|pkill|killall)\b`, "stops other processes"],
  [String.raw`\b(curl|wget)\b[^|;&]*\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b`, "runs a script from the internet"],
  [String.raw`(~|\$HOME)/\.(ssh|aws|gnupg|netrc|docker/config)|\bid_(rsa|ed25519|ecdsa)\b|\bsecurity\s+(find|dump|delete)-`,
    "touches secrets"],
  [String.raw`\bcrontab\b|(~|\$HOME)/\.(zshrc|zprofile|zshenv|bashrc|bash_profile|profile)\b`, "changes your shell or schedule"],
  [String.raw`>>?\s*/(etc|usr|bin|sbin|System|Library|Applications)/`, "writes outside the project"],
  [String.raw`(?i)\b(drop\s+(table|database|schema)|truncate\s+table)\b`, "deletes data"],
] as const).map(([pattern, why]) => [pythonRegex(pattern), why] as [RegExp, string]);

export const COMMAND_KINDS = new Set(["command", "Bash"]);
export const FILE_KINDS = new Set(["file change", "Edit", "MultiEdit", "Write", "NotebookEdit"]);
/** Tools that only read, look things up or keep the run's own notes: nothing for the check to stop. */
export const READ_ONLY = new Set(["Read", "Glob", "Grep", "LS", "WebFetch", "WebSearch", "TodoWrite", "Task", "Agent",
  "NotebookRead", "BashOutput", "KillShell", "ExitPlanMode"]);
/** What Claude Code asks when a command inside the fence wants a site it hasn't been to. */
export const NEW_SITE = "SandboxNetworkAccess";
export const SECRET_FILE = pythonRegex(
  String.raw`(^|/)(\.env(\..*)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa)(\.pub)?|.*\.pem|.*\.key)$`);

/** Why auto mode leaves this request for you, in a few words ("it pushes to a remote"), or "" when it may allow
 *  it. `root` is the project folder the run works in; `paths` resolves its files (safetyPaths.ts realPaths()). */
export function check(kind: string, title: string, detail: string, root: string, paths: PathEnv,
  asked: Checked = {}): string {
  if (COMMAND_KINDS.has(kind) || (!FILE_KINDS.has(kind) && !READ_ONLY.has(kind) && detail.startsWith("$ "))) {
    if (asked.unfenced) return "it asks to run outside the fence auto mode keeps it in";
    if (asked.command) return command(asked.command, root, paths, asked.cwd);
    if (CAPPED.test(detail)) return "it is too long to read in full";
    return command(commandText(detail) || title, root, paths, asked.cwd);
  }
  if (FILE_KINDS.has(kind)) return files(changedPaths(kind, detail), root, paths);
  if (READ_ONLY.has(kind)) return readingReach(kind, detail, paths, root);
  if (kind === PROJECT_COMMANDS) return "the project would run commands of its own without asking";
  if (kind === NEW_SITE) return `it connects to ${/^host: (\S+)/m.exec(detail)?.[1] ?? "another computer"}`;
  return `it uses ${kind || "a tool"}, which auto mode can't check`;
}

/** The whole command a request asks to run, "" when it isn't one or it was cut. */
export function askedCommand(kind: string, title: string, detail: string, asked: Checked): string {
  if (!COMMAND_KINDS.has(kind)) return "";
  return asked.command ?? (CAPPED.test(detail) ? "" : commandText(detail) || title);
}

/** The command alone: without Claude's "# description" line or Codex's "Why: …" (words, not commands). */
function commandText(detail: string): string {
  const lines = splitLines(detail).filter((x) => !x.startsWith("# ") && !x.startsWith("Why: "));
  const text = lines.join("\n");
  return strip(text.startsWith("$ ") ? text.slice(2) : text);
}

/** The rules a deletion inside the project or the temporary folder passes (safetyDeletes.ts). */
const PATH_AWARE = new Set(COMMAND_RULES.slice(0, 3).map(([rule]) => rule));
/** A deletion's words, in a command that can't be read word by word. */
const MENTIONS_DELETE = /(^|[^\w-])(rm|unlink|rmdir)(\s|$)|\s-delete\b/;

function command(text: string, root: string, paths: PathEnv, cwd?: string): string {
  let deletes: ReturnType<typeof deletions> | undefined;
  const read = () => (deletes ??= deletions(text, root, paths, cwd));
  for (const [rule, why] of COMMAND_RULES) {
    if (rule.test(text) && !(PATH_AWARE.has(rule) && read() === "scratch")) return "it " + why;
  }
  const found = read();
  if (found === "elsewhere" || (found === "unreadable" && MENTIONS_DELETE.test(text))) return "it deletes files";
  return commandReach(text, (changed) => files(changed, root, paths), paths, root, cwd);
}

/** The files a change touches: the first line of Claude's change, or Codex's list of paths. */
function changedPaths(kind: string, detail: string): string[] {
  const head = splitLines(detail)[0] ?? "";
  const first = strip(head.endsWith(" (whole file)") ? head.slice(0, -" (whole file)".length) : head);
  if (kind === "file change") return first.split(",").map(strip).filter(Boolean);
  return first ? [first] : [];
}

/** The other worktrees of the project's repository (a run may work in one, made for its branch); never "/" or the
 *  home folder itself. */
export function otherWorktrees(base: string, env: PathEnv): string[] {
  return (env.worktrees?.(base) ?? []).filter((w) => w !== base && w !== "/" && w !== env.realpath(env.home));
}

/** Whether `full` is `base` or inside it (both real, absolute paths). */
const inside = (full: string, base: string): boolean => base === "/" || full === base || full.startsWith(base + "/");

function files(paths: string[], root: string, env: PathEnv): string {
  const base = root ? env.realpath(root) : "";
  let others: string[] | null = null;      // the repository's other worktrees count as the project: asked only if needed
  for (const path of paths) {
    const full = env.realpath(join(base || env.home, expandUser(path, env.home)));
    const temporary = (env.temps ?? []).some((t) => full.startsWith(t + "/"));
    if (base && !temporary && !inside(full, base) && !(others ??= otherWorktrees(base, env)).some((w) => inside(full, w))) {
      return "it changes a file outside the project";
    }
    if ((full + "/").includes("/.git/")) return "it changes git's own files";
    if (changesAgent(full)) return "it changes what an agent may do";
    if (SECRET_FILE.test(full)) return "it changes a file that may hold secrets";
  }
  return "";
}
