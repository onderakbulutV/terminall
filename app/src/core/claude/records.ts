// What the transcript parser reads out of single records: a tool call's one-line summary and full input, a tool
// result's text, a prompt without paste markers, the folders a tool touched, and the context a reply saw.
import { clip, shortPath } from "@shared/format";
import { arr, isObject, num, obj, str, type Json } from "../json";

export const DETAIL_CHARS = 2000; // a tool's full input, kept for the timeline

/** One line about a tool call: the command's description, the file, the pattern… */
export function toolSummary(name: string, input: Json, home: string): string {
  if (name === "Bash") return str(input.description) || str(input.command);
  for (const key of ["file_path", "notebook_path", "path"]) {
    if (str(input[key])) return shortPath(str(input[key]), home);
  }
  for (const key of ["pattern", "description", "url", "query", "skill", "prompt"]) {
    if (input[key]) return String(input[key]);
  }
  return "";
}

/** A tool call's input in full, for the timeline: the command for Bash, else its fields. */
export function toolDetail(name: string, input: Json, limit = DETAIL_CHARS): string {
  let text: string;
  if (name === "Bash" && input.command) {
    text = "$ " + String(input.command) + (input.description ? `\n# ${String(input.description)}` : "");
  } else {
    text = Object.entries(input)
      .filter(([key]) => !["old_string", "new_string", "content"].includes(key))
      .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join("\n");
  }
  return clip(text, limit);
}

/** The text of a tool result's content (a string, or a list of text blocks). */
export function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  return arr(content)
    .filter((b) => isObject(b) && b.type === "text")
    .map((b) => str(obj(b).text))
    .join("\n");
}

const PASTE = /\n*<pasted_content id="([^"]*)">\n([\s\S]*?)\n<\/pasted_content id="\1">\n*/g;

/** A prompt without Claude Code's paste markers: a long paste is kept between <pasted_content> tags, and a
 *  paste that arrived in pieces goes on as typed text after them. */
export function unwrapPastes(text: string): string {
  return text.includes("<pasted_content") ? text.replace(PASTE, (_m, _id: string, body: string) => body) : text;
}

/** Tokens the model saw for a reply: the prompt side of its last main iteration. The top-level usage sums every
 *  iteration (and advisor calls), so it would overstate the context. */
export function contextTokens(usage: Json): number {
  const iterations = arr(usage.iterations).filter((it) => (str(obj(it).type) || "message") === "message");
  const u = iterations.length ? obj(iterations[iterations.length - 1]) : usage;
  return num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens);
}

const ABS_PATH =
  /"(\/(?:Users|Volumes|opt|private)\/[^"\n]+)"|'(\/(?:Users|Volumes|opt|private)\/[^'\n]+)'|(\/(?:Users|Volumes|opt|private)\/[^\s"';|&)]+)/g;

/** The folders named by absolute paths in a tool's input (to tell which session changed files on disk). */
export function extractDirs(input: Json): Set<string> {
  const out = new Set<string>();
  for (const value of Object.values(input)) {
    if (typeof value !== "string" || !value.includes("/")) continue;
    for (const m of value.matchAll(ABS_PATH)) {
      const path = (m[1] || m[2] || m[3] || "").replace(/\/+$/, "");
      if (!path) continue;
      const base = path.slice(path.lastIndexOf("/") + 1);
      out.add(base.includes(".") ? path.slice(0, path.lastIndexOf("/")) : path);
    }
  }
  return out;
}
