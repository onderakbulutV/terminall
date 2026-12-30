// A run's approval as the card shows it and auto mode's safety check (safety.ts) reads it.
import type { Action } from "@shared/agentHost";
import { toolDetail, toolSummary } from "../../claude/records";
import { obj, str, type Json } from "../../json";
import { cpLen, cpSlice } from "../text";
import { oneLine, splitLines } from "./lines";

const TITLE = 200;             // characters of an approval's title
export const DETAIL = 20_000;  // characters of an approval's detail: you see all of what you allow, or are told it is cut

export interface Asked extends Checked {
  kind: string;
  title: string;
  detail: string;
}

/** What the safety check reads besides the detail: the whole command when the detail had to be cut, and the folder
 *  the agent said it runs in. */
export interface Checked {
  command?: string;
  cwd?: string;
  /** It asks to run outside the fence (runs/fence.ts). */
  unfenced?: boolean;
}

/** The end capped() gives a detail it shortened. */
export const CAPPED = /\n… \([\d,]+ more characters not shown\)$/;

/** An approval for what the agent asks to do. `home` shortens the paths a title shows. */
export function describe(action: Action, home: string): Asked {
  const why = action.kind !== "tool" && action.reason ? `\n\nWhy: ${action.reason}` : "";
  switch (action.kind) {
    case "command":
      return { kind: "command", title: oneLine(`run ${action.command}`, TITLE), detail: capped(action.command + why),
        ...(cpLen(action.command + why) > DETAIL ? { command: action.command } : {}), ...(action.cwd ? { cwd: action.cwd } : {}) };
    case "files": {
      const paths = action.paths.join(", ");
      return { kind: "file change", title: oneLine(paths ? `change files: ${paths}` : "change files", TITLE), detail: capped(paths + why) };
    }
    case "tool": {
      const input = obj(action.input as Json);
      const title = action.name === "SandboxNetworkAccess" ? oneLine(`connect to ${str(input.host)}`, TITLE) : oneLine(action.description || `${action.name} ${toolSummary(action.name, input, home)}`, TITLE);
      const detail = changeDetail(action.name, input);
      const command = str(input.command);
      // the tool's own name is what auto mode checks; a long command is cut in the detail, so it is kept whole
      return { kind: action.name, title, detail, ...(command && !detail.includes(command) ? { command } : {}),
        ...(input.dangerouslyDisableSandbox === true ? { unfenced: true } : {}) };
    }
  }
}

/** At most DETAIL characters, saying how many more there were. */
export function capped(text: string): string {
  const n = cpLen(text);
  return n <= DETAIL ? text : cpSlice(text, 0, DETAIL) + `\n… (${(n - DETAIL).toLocaleString("en-US")} more characters not shown)`;
}

/** What the user approves, in full: the command, or the file and the text it changes. */
export function changeDetail(tool: string, input: Json): string {
  const path = str(input.file_path) || str(input.notebook_path);
  if (tool === "Edit" || tool === "MultiEdit") {
    const edits = Array.isArray(input.edits) ? input.edits.map(obj) : [input];
    const parts = [path];
    for (const e of edits) {
      const old = splitLines(text(e.old_string)).map((x) => "- " + x);
      const now = splitLines(text(e.new_string)).map((x) => "+ " + x);
      parts.push([...old, ...now].join("\n"));
    }
    return capped(parts.join("\n\n"));
  }
  if (tool === "Write") return capped(`${path} (whole file)\n\n${text(input.content)}`);
  return capped(toolDetail(tool, input, Infinity));
}

/** A field as text, "" when it is missing. */
const text = (value: unknown): string => (value === undefined ? "" : typeof value === "string" ? value : String(value));
