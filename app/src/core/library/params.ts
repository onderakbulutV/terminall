// {{parameters}} in saved prompts, commands and chain steps: {{name}} or {{name:default}}. Filled-in values
// are single lines, like everything the message field sends.
import { obj } from "../json";
import { cleanCommand } from "./text";

const PARAM = /\{\{\s*([A-Za-z_][\p{L}\p{N}_-]{0,30})\s*(?::([^{}]*))?\}\}/gu;

export interface Param {
  name: string;
  /** null when the parameter has no default. */
  default: string | null;
}

/** Each parameter once, in order of first use. */
export function params(text: string): Param[] {
  const seen = new Set<string>();
  const out: Param[] = [];
  for (const m of text.matchAll(PARAM)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ name: m[1], default: m[2] !== undefined ? m[2].trim() : null });
  }
  return out;
}

export interface Rendered {
  /** The single line that would be sent. */
  text: string;
  /** The parameters that still need a value. */
  missing: string[];
}

/** The text with its parameters filled in from `values`, then their defaults. */
export function render(text: string, values: unknown = {}): Rendered {
  const clean = new Map<string, string>();
  for (const [k, v] of Object.entries(obj(values))) if (typeof v === "string") clean.set(k, cleanCommand(v));
  const missing: string[] = [];
  const filled = text.replace(PARAM, (whole: string, name: string, fallback: string | undefined) => {
    const value = clean.get(name) ?? "";
    if (value) return value;
    if (fallback !== undefined && fallback.trim()) return fallback.trim();
    if (!missing.includes(name)) missing.push(name);
    return whole;
  });
  return { text: cleanCommand(filled), missing };
}
