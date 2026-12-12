// Text as the message field sends it: one line, with nothing that a terminal could take as a key.

/** Characters Python's str.isprintable() refuses: control, format, unassigned, private-use and
 *  separator characters (the plain space is the one separator kept). */
const UNPRINTABLE = /[\p{C}\p{Zl}\p{Zp}\p{Zs}]/gu;

/** Single line; newlines and control characters are dropped (as messaging.clean_command). */
export function cleanCommand(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(UNPRINTABLE, (c) => (c === " " ? c : "")).trim();
}

/** A field read from untrusted input as text: strings as they are, numbers written out, else "". */
export function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "number" && value ? String(value) : "";
}
