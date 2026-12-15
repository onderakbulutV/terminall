import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { eachNewLine, readTail, type ReadTail } from "./files";
import { tempDir } from "./testing/fixtures";

describe("reading new lines a part at a time", () => {
  const lines = (text: string, max: number) => {
    const path = join(tempDir(), "t.jsonl");
    writeFileSync(path, text);
    const reads: number[] = [];
    const read: ReadTail = (p, offset, limit) => { reads.push(offset); return readTail(p, offset, limit); };
    const seen: string[] = [];
    const end = eachNewLine(read, path, 0, read(path, 0, max)!, (line) => seen.push(line.toString()), max);
    return { seen, end, reads };
  };

  it("reads every complete line, a few bytes at a time, and stops before a line still being written", () => {
    const { seen, end, reads } = lines("one\ntwo\nthree\npart", 6);
    expect(seen).toEqual(["one", "two", "three"]);
    expect(end).toBe("one\ntwo\nthree\n".length);
    expect(reads.length).toBeGreaterThan(2);
  });

  it("reads more at once for a line longer than a part", () => {
    const long = "x".repeat(40);
    expect(lines(`a\n${long}\nb\n`, 8).seen).toEqual(["a", long, "b"]);
  });

  it("reads the whole file at once when the reader doesn't limit it", () => {
    const path = join(tempDir(), "u.jsonl");
    writeFileSync(path, "a\nb\n");
    const seen: string[] = [];
    expect(eachNewLine(readTail, path, 0, readTail(path, 0)!, (l) => seen.push(l.toString()))).toBe(4);
    expect(seen).toEqual(["a", "b"]);
  });
});
