// The command field's commands (/create, /close, /interrupt, /focus, /restart, /help): parsing one line.
import { shlexSplit } from "./shlex";

export const COMMANDS = ["/create terminal-session", "/create claude-session", "/close", "/interrupt", "/focus",
  "/restart", "/help"] as const;

export const HELP_TEXT = "Commands (Tab completes):\n"
  + "/create terminal-session [folder] [--name name]  → new terminal\n"
  + "/create claude-session [folder] [--name name]  → starts claude in a new terminal\n"
  + "/close  → closes the selected row's terminal (asks to confirm)\n"
  + "/interrupt  → sends Ctrl+C to the selected row\n"
  + "/focus  → shows the selected row's terminal\n"
  + "/restart  → restarts terminALL (picks up code and settings changes)\n"
  + "/help  → this list\n"
  + "Without a folder, the selected row's folder is used.";

export const CREATE_USAGE = "Usage: /create terminal-session [folder] [--name name]  or  /create claude-session …";

export type Severity = "information" | "warning" | "error";

/** A message for the user, shown under the command field. */
export interface CommandNotice {
  message: string;
  severity: Severity;
  /** Seconds it stays up. */
  timeout: number;
  title?: string;
}

export const notice = (message: string, severity: Severity = "information", timeout = 4, title?: string): CommandNotice =>
  (title === undefined ? { message, severity, timeout } : { message, severity, timeout, title });

export type CreateMode = "terminal" | "claude";

export type Command =
  | { name: "help" | "restart" | "focus" | "close" | "interrupt" }
  | { name: "create"; mode: CreateMode; path: string | null; title: string };

/** One parsed command line, or the notice that says what is wrong with it (an empty message for an
 *  empty line). */
export function parseCommand(raw: string): Command | CommandNotice {
  let tok: string[];
  try {
    tok = shlexSplit(raw);
  } catch (e) {
    return notice(`Could not parse the command: ${e instanceof Error ? e.message : String(e)}`, "error");
  }
  if (!tok.length) return notice("");
  if (!tok[0].startsWith("/")) tok[0] = "/" + tok[0];
  const c = tok[0].toLowerCase();
  if (c === "/help" || c === "/?") return { name: "help" };
  if (c === "/restart") return { name: "restart" };
  if (c === "/focus" || c === "/close" || c === "/interrupt") return { name: c.slice(1) as "focus" | "close" | "interrupt" };
  if (c !== "/create") return notice(`Unknown command: ${tok[0]} — /help`, "warning");
  const mode = createMode((tok[1] ?? "").toLowerCase());
  if (!mode) return notice(CREATE_USAGE, "warning", 8);
  return { name: "create", mode, ...createArgs(tok.slice(2)) };
}

function createMode(what: string): CreateMode | null {
  if (["terminal-session", "terminal", "term"].includes(what)) return "terminal";
  if (["claude-session", "claude"].includes(what)) return "claude";
  return null;
}

/** The folder and the --name (or -n) of /create; the last folder given wins. */
function createArgs(rest: string[]): { path: string | null; title: string } {
  let title = "";
  let path: string | null = null;
  for (let i = 0; i < rest.length; i += 1) {
    if ((rest[i] === "--name" || rest[i] === "-n") && i + 1 < rest.length) title = rest[++i];
    else path = rest[i];
  }
  return { path, title };
}

export const isNotice = (value: Command | CommandNotice): value is CommandNotice => "message" in value;
