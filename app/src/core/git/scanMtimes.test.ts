import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanMtimes } from "./scanMtimes";
import { realTempDir } from "./testRepo";

function touch(root: string, rel: string, mtime: number): string {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "x\n");
  utimesSync(path, mtime, mtime);
  return path;
}

describe("scanMtimes", () => {
  it("finds files changed since a time, skipping hidden, build and noisy files", () => {
    const root = realTempDir();
    const now = Math.floor(Date.now() / 1000);
    const fresh = touch(root, "src/app.py", now);
    touch(root, "src/old.py", now - 7200);
    touch(root, ".git/index", now);
    touch(root, "node_modules/pkg/index.js", now);
    touch(root, "Assets.xcassets/icon.json", now);
    touch(root, "server.log", now);
    touch(root, ".env", now);
    const found = scanMtimes(root, now - 60, "/Users/test");
    expect([...found.keys()]).toEqual([fresh]);
    expect(found.get(fresh)).toBeCloseTo(now, 3);
  });

  it("stops at the depth limit and never scans the home folder", () => {
    const root = realTempDir();
    const now = Date.now() / 1000;
    const shallow = touch(root, "a/b.py", now);
    touch(root, "a/b/c/d.py", now);
    expect([...scanMtimes(root, 0, "/Users/test", { maxDepth: 1 }).keys()]).toEqual([shallow]);
    expect(scanMtimes(root, 0, root).size).toBe(0);
    expect(scanMtimes(root + "/", 0, root).size).toBe(0);
    expect(scanMtimes(join(root, "missing"), 0, "/Users/test").size).toBe(0);
  });
});
