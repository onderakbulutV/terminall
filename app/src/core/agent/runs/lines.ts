// Python's line and whitespace handling, for the agent's modules that must read text exactly as terminALL's Python
// app does (the safety check above all). The rest of the Python text helpers are in ../text.ts.
import { cpLen, cpSlice, squeeze } from "../text";

/** The characters Python's str.strip() and str.isspace() count as whitespace. */
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEADING = new RegExp(`^[${SPACE}]+`, "u");
const TRAILING = new RegExp(`[${SPACE}]+$`, "u");

/** Where Python's str.splitlines() breaks a line. */
const BREAK = /\r\n|[\n\v\f\r\x1c\x1d\x1e\x85\u2028\u2029]/u;

/** The lines of a text, as Python's str.splitlines(): no empty last line, and none at all for "". */
export function splitLines(text: string): string[] {
  const lines = text.split(BREAK);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** The text without whitespace at either end (Python's str.strip()). */
export const strip = (text: string): string => text.replace(LEADING, "").replace(TRAILING, "");

/** The text without whitespace at its end (Python's str.rstrip()). */
export const rstrip = (text: string): string => text.replace(TRAILING, "");

/** The text on one line, its whitespace squeezed, cut to `limit` characters with "…" (base.py's one_line). */
export function oneLine(text: string, limit = 300): string {
  const line = squeeze(text);
  return cpLen(line) <= limit ? line : cpSlice(line, 0, limit - 1) + "…";
}
