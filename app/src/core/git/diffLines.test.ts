import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { diffLines, fileLines, splitLines } from "./diffLines";
import { realTempDir } from "./testRepo";

describe("diffLines", () => {
  it("gives plain records with old and new line numbers", () => {
    const raw = "diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -3,2 +3,2 @@\n keep\n-old\n+new\n\\ No newline at end of file\n";
    const { lines, more } = diffLines(raw);
    expect(lines.map((l) => l.kind)).toEqual(["file", "meta", "path", "path", "hunk", "ctx", "del", "add", "note"]);
    expect([lines[5].old, lines[5].new]).toEqual([3, 3]);
    expect([lines[6].old, lines[6].new]).toEqual([4, null]);
    expect([lines[7].old, lines[7].new]).toEqual([null, 4]);
    expect(more).toBe(0);
    expect(diffLines(raw, 2).more).toBe(splitLines(raw).length - 2);
  });

  it("reads a commit header as a file line and its message as meta", () => {
    const { lines } = diffLines("commit abc · T · 2 hours ago\n    Fix it\n\ndiff --git a/x b/x\n");
    expect(lines.map((l) => l.kind)).toEqual(["file", "meta", "plain", "file"]);
  });

  it("splits lines like Python's splitlines", () => {
    expect(splitLines("a\r\nb\rc\n")).toEqual(["a", "b", "c"]);
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\n\n")).toEqual(["a", ""]);
    expect(splitLines("a\u2028b\x85c\fd")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("fileLines", () => {
  it("cuts long files and refuses binary and missing ones", () => {
    const dir = realTempDir();
    writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n");
    writeFileSync(join(dir, "b.bin"), Buffer.from([0, 1]));
    expect(fileLines(join(dir, "a.txt"), 2)).toEqual({ lines: ["one", "two"], more: 1, problem: "" });
    expect(fileLines(join(dir, "b.bin")).problem).toMatch(/^binary/);
    expect(fileLines(join(dir, "missing")).problem).toBe("could not read: No such file or directory");
    expect(fileLines(dir).problem).toMatch(/^could not read/);
  });
});
