import { closeSync, openSync, readSync, statSync } from "node:fs";

/** What a file holds from `offset` on, and its size; null when it can't be read. */
export type ReadTail = (path: string, offset: number) => { size: number; chunk: Buffer } | null;

/** Reads the end of a file from disk (only the bytes written since `offset`). */
export const readTail: ReadTail = (path, offset) => {
  let fd: number | null = null;
  try {
    const { size } = statSync(path);
    if (size <= offset) return { size, chunk: Buffer.alloc(0) };
    fd = openSync(path, "r");
    const chunk = Buffer.alloc(size - offset);
    const read = readSync(fd, chunk, 0, chunk.length, offset);
    return { size, chunk: chunk.subarray(0, read) };
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
};

/** The complete lines of a chunk (up to its last newline) and how many bytes they take. */
export function completeLines(chunk: Buffer): { lines: Buffer[]; bytes: number } {
  const end = chunk.lastIndexOf(0x0a);
  if (end < 0) return { lines: [], bytes: 0 };
  const lines: Buffer[] = [];
  let start = 0;
  for (let i = chunk.indexOf(0x0a); i >= 0 && i <= end; i = chunk.indexOf(0x0a, i + 1)) {
    let line = chunk.subarray(start, i);
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, -1);
    if (line.length) lines.push(line);
    start = i + 1;
  }
  return { lines, bytes: end + 1 };
}
