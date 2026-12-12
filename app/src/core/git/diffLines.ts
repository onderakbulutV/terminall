// A diff, or a file without one, as plain line records the interface draws from.
import { closeSync, openSync, readSync } from "node:fs";

const MAX_FILE_BYTES = 400_000;
const BINARY_PROBE = 4000;

/** file (diff --git / commit), meta (index, mode…), path (+++/---), hunk (@@), add, del, note ("\ No newline…"),
 *  ctx (an unchanged line inside a hunk), plain (anything else). */
export type DiffLineKind = "file" | "meta" | "path" | "hunk" | "add" | "del" | "note" | "ctx" | "plain";

export interface DiffLine {
  kind: DiffLineKind;
  old: number | null;      // line number in the old file
  new: number | null;      // line number in the new file
  text: string;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const META = ["index ", "new file", "deleted file", "similarity", "rename", "old mode", "new mode", "Binary"];

/** Each line of a unified diff with its kind and line numbers, and how many lines were cut off after `maxLines`. */
export function diffLines(raw: string, maxLines = 4000): { lines: DiffLine[]; more: number } {
  const all = splitLines(raw);
  const lines: DiffLine[] = [];
  let o = 0, n = 0, inHunk = false;
  for (const text of all.slice(0, maxLines)) {
    let kind: DiffLineKind, old: number | null = null, nu: number | null = null;
    if (text.startsWith("diff --git") || text.startsWith("commit ")) {
      inHunk = false;
      kind = "file";
    } else if (!inHunk && (META.some((m) => text.startsWith(m)) || text.startsWith("    "))) {
      kind = "meta";
    } else if (text.startsWith("+++") || text.startsWith("---")) {
      kind = "path";
    } else if (text.startsWith("@@")) {
      const m = HUNK.exec(text);
      if (m) [o, n] = [Number(m[1]), Number(m[2])];
      inHunk = true;
      kind = "hunk";
    } else if (inHunk && text.startsWith("+")) {
      [kind, nu] = ["add", n++];
    } else if (inHunk && text.startsWith("-")) {
      [kind, old] = ["del", o++];
    } else if (inHunk && text.startsWith("\\")) {
      kind = "note";
    } else if (inHunk) {
      [kind, old, nu] = ["ctx", o++, n++];
    } else {
      kind = "plain";
    }
    lines.push({ kind, old, new: nu, text });
  }
  return { lines, more: Math.max(0, all.length - maxLines) };
}

/** A file's lines, for files without a diff, with how many were cut off. `problem` is set, and the lines empty,
 *  when the file can't be read or is binary. */
export function fileLines(path: string, maxLines = 400): { lines: string[]; more: number; problem: string } {
  let data: Buffer;
  try {
    data = readStart(path, MAX_FILE_BYTES);
  } catch (e) {
    return { lines: [], more: 0, problem: `could not read: ${reason(e)}` };
  }
  if (data.subarray(0, BINARY_PROBE).includes(0)) return { lines: [], more: 0, problem: "binary file — contents not shown" };
  const lines = splitLines(data.toString("utf8"));
  return { lines: lines.slice(0, maxLines), more: Math.max(0, lines.length - maxLines), problem: "" };
}

/** Lines split on every line break Python's str.splitlines knows, with no empty last line. */
export function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function readStart(path: string, bytes: number): Buffer {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(bytes);
    return buf.subarray(0, readSync(fd, buf, 0, bytes, 0));
  } finally {
    closeSync(fd);
  }
}

/** Why a file couldn't be read, in words ("No such file or directory"). */
function reason(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code;
  const words: Record<string, string> = { ENOENT: "No such file or directory", EACCES: "Permission denied",
    EISDIR: "Is a directory", EPERM: "Operation not permitted", ENOTDIR: "Not a directory" };
  return (code && words[code]) || (e instanceof Error ? e.message : String(e));
}
