// What a Codex tool call runs, in one line, read from its response_item (the arguments Codex sent).
import { isObject, obj, parseLine, str, type Json } from "../json";

const EXEC_CMD = /\bcmd\s*:\s*"((?:[^"\\]|\\.)*)"/;
const LOGIN_SHELLS = [["bash", "-lc"], ["/bin/zsh", "-lc"], ["zsh", "-lc"]];

/** The command a function_call, custom_tool_call or local_shell_call runs, or the tool's name. */
export function callText(item: Json): string {
  if (item.type === "local_shell_call") return shellCommand(obj(item.action).command);
  const raw = str(item.input) || str(item.arguments);
  if (raw.includes("apply_patch")) return "apply_patch";
  const exec = EXEC_CMD.exec(raw);
  if (exec) {
    const decoded = parseLine(`"${exec[1]}"`);
    return typeof decoded === "string" ? decoded : exec[1];
  }
  const args = parseLine(raw);
  if (args === undefined) return str(item.name) || "tool";
  const cmd = isObject(args) ? args.command || args.cmd : undefined;
  if (Array.isArray(cmd)) return loginShellCommand(cmd);
  return text(cmd) || str(item.name) || "tool";
}

/** `bash -lc "<script>"` shows only its script; any other argument list is joined. */
function loginShellCommand(cmd: unknown[]): string {
  const [a, b] = cmd;
  const viaShell = LOGIN_SHELLS.some(([x, y]) => a === x && b === y);
  return viaShell ? text(cmd[cmd.length - 1]) : cmd.map(text).join(" ");
}

function shellCommand(cmd: unknown): string {
  if (Array.isArray(cmd)) return cmd.map(text).join(" ");
  return text(cmd);
}

/** A JSON value as text ("" for nothing). */
function text(value: unknown): string {
  if (!value) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
