import { closeSync, openSync, readSync, statSync } from "node:fs";

/** What a file holds from `offset` on (at most `max` bytes of it, when given), and its size; null when it can't be
 *  read. */
export type ReadTail = (path: string, offset: number, max?: number) => { size: number; chunk: Buffer } | null;

/** Reads the end of a file from disk (only the bytes written since `offset`). */
export const readTail: ReadTail = (path, offset, max = Infinity) => {
  let fd: number | null = null;
  try {
    const { size } = statSync(path);
    if (size <= offset) return { size, chunk: Buffer.alloc(0) };
    fd = openSync(path, "r");
    const chunk = Buffer.alloc(Math.min(size - offset, max));
    const read = readSync(fd, chunk, 0, chunk.length, offset);
    return { size, chunk: chunk.subarray(0, read) };
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
};

/** How much of a file is read at once: a long transcript read for the first time is read a few MB at a time, so it
 *  is never in memory whole. */
export const READ_CHUNK = 8 * 1024 * 1024;

/** Hands each complete line from `offset` on to `each`, reading READ_CHUNK bytes at a time (more when one line is
 *  longer), starting with `first`, what was read at `offset`. Returns the offset after the last complete line. */
export function eachNewLine(read: ReadTail, path: string, offset: number, first: { size: number; chunk: Buffer },
  each: (line: Buffer) => void, part = READ_CHUNK): number {
  let tail: { size: number; chunk: Buffer } | null = first;
  let max = part;
  while (tail && tail.chunk.length) {
    const { lines, bytes } = completeLines(tail.chunk);
    if (!bytes) {                                  // no whole line yet: a line longer than what was read, or one being written
      if (tail.chunk.length < max || offset + tail.chunk.length >= tail.size) break;
      max *= 2;
    } else {
      offset += bytes;
      for (const line of lines) each(line);
      if (offset >= tail.size) break;
    }
    tail = read(path, offset, max);
  }
  return offset;
}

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
