// A request as it is sent to whoever drafts: tidied, and within the limit.
import { printable } from "./text";

export const MAX_REQUEST = 4000;

/** The request as written, paragraphs and lists kept: trailing spaces and runs of blank lines go, and nothing
 *  that could press keys stays (it is only sent to whoever drafts, never typed). */
export function tidyRequest(text: string): string {
  const lines: string[] = [];
  for (const raw of (text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    const line = printable(raw.replace(/\t/g, "    ")).trimEnd();
    if (line || (lines.length && lines[lines.length - 1])) lines.push(line);
  }
  return lines.join("\n").trim();
}
