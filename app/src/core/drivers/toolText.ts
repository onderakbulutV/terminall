// How a tool call reads in a chat, whoever made it: one line about it, and what a permission request shows in full.
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The first non-empty line of `s`, cut to `max` characters. */
export const firstLine = (s: string, max = 160): string => {
  const line = s.split("\n").find((l) => l.trim()) ?? "";
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
};

/** `path` as it reads from `cwd` when it is inside it ("src/app.ts"), else as it is. */
export const shortPath = (path: string, cwd: string): string =>
  cwd && path.startsWith(cwd.replace(/\/+$/, "") + "/") ? path.slice(cwd.replace(/\/+$/, "").length + 1) : path;

const OUTPUT_MAX = 4000;

/** A tool's output, shortened. */
export const clip = (text: string): string => (text.length > OUTPUT_MAX ? text.slice(0, OUTPUT_MAX) + "\n…" : text);

/** A Claude Code tool call in one line: the command, file, pattern or address it is about (files inside `cwd` by
 *  their path in it). */
export function toolSummary(tool: string, input: unknown, cwd = ""): string {
  const i = obj(input);
  const path = shortPath(str(i.file_path) || str(i.notebook_path) || str(i.path), cwd);
  switch (tool) {
    case "Bash": return firstLine(str(i.command));
    case "Read": case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": return path;
    case "Grep": return `“${str(i.pattern)}”${path ? " in " + path : ""}`;
    case "Glob": return str(i.pattern);
    case "WebFetch": return str(i.url);
    case "WebSearch": return str(i.query);
    case "Task": case "Agent": return str(i.description);
    case "TodoWrite": return "the to-do list";
    default:
      // terminALL's Git tools name a pull request, and how to merge it
      if (tool.startsWith("mcp__terminall__")) return typeof i.number === "number" ? `#${i.number}${i.method ? ` with ${str(i.method)}` : ""}` : "";
      return firstLine(JSON.stringify(i), 120);
  }
}

const SHOWN = 20_000;
/** A long text as a permission request shows it: whole, or saying how much of it isn't there. */
export const whole = (text: string, most = SHOWN): string =>
  (text.length > most ? `${text.slice(0, most)}\n… (${(text.length - most).toLocaleString("en-US")} more characters not shown)` : text);

/** What a permission request shows in full: the whole command, or the file and what goes into it. */
export function permissionDetail(tool: string, input: unknown, cwd = ""): string {
  const i = obj(input);
  const file = shortPath(str(i.file_path), cwd);
  if (tool === "Bash") return str(i.command);
  if (tool === "Write") return `${file}\n\n${whole(str(i.content))}`;
  if (tool === "Edit") return `${file}\n\n- ${whole(str(i.old_string), SHOWN / 2)}\n+ ${whole(str(i.new_string), SHOWN / 2)}`;
  return whole(JSON.stringify(i, null, 2));
}

/** A tool's name as a chat shows it: another server's as "tool (server)". */
export function toolLabel(tool: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  return m ? `${m[2]} (${m[1]})` : tool;
}
