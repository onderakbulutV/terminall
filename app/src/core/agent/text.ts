// Text helpers that behave as Python's do, so prompts, sizes and checks come out the same as in terminALL's
// Python app: lengths and cuts count code points, whitespace is Python's, JSON has Python's separators.

/** The characters Python's str.split() splits on. */
const PY_SPACE = /[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/u;

/** Anything Python's str.isprintable() rejects: control, format, private and unassigned characters, line and
 *  paragraph separators, and every space but the plain one. */
const UNPRINTABLE = /(?! )[\p{C}\p{Z}]/gu;

/** Characters (code points), as Python's len() counts them. */
export const cpLen = (text: string): number => [...text].length;

/** The code points from `start` to `end`, as Python's text[start:end] (negative counts from the end). */
export function cpSlice(text: string, start: number, end?: number): string {
  return [...text].slice(start, end).join("");
}

/** The words of a text, split on any run of whitespace (Python's str.split()). */
export const words = (text: string): string[] => text.split(PY_SPACE).filter(Boolean);

/** The text on one line, its whitespace squeezed to single spaces (Python's " ".join(text.split())). */
export const squeeze = (text: string): string => words(text).join(" ");

/** A stand-in for Python's str.casefold(), used for every case-insensitive comparison here. */
export const fold = (text: string): string => text.toLowerCase();

/** The text without what Python's str.isprintable() rejects (newlines and tabs included). */
export const printable = (text: string): string => text.replace(UNPRINTABLE, "");

/** One line of plain text: newlines and tabs become spaces, and anything that could press keys is dropped. */
export function cleanCommand(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(UNPRINTABLE, "").trim();
}

/** Escapes text for use inside a regular expression with the "u" flag. */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** JSON as Python's json.dumps(value, ensure_ascii=False) writes it: ", " between items, ": " after keys. */
export function pyDumps(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(pyDumps).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    const items = Object.entries(value).filter(([, v]) => v !== undefined);
    return `{${items.map(([k, v]) => `${JSON.stringify(k)}: ${pyDumps(v)}`).join(", ")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Plain text compared by code point, as Python's sorted() orders strings. */
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Grok by its name: capitalised only, since "grok" is also a word ("help me grok the parser"). */
export const GROK_NAME = /(?<![\p{L}\p{N}_])Grok(?: CLI)?(?![\p{L}\p{N}_])/u;
