import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { badgeFor } from "./changes";
import { fileDiff, ignoredPaths } from "./diff";
import { statusEntries } from "./status";
import { dirtyRepo, g, realTempDir } from "./testRepo";

describe("status and diffs", () => {
  it("lists uncommitted changes with lines added and removed", () => {
    const repo = dirtyRepo();
    const entries = new Map(statusEntries(repo).map((e) => [e.path, e]));
    const app = entries.get("app.py")!;
    expect(app.xy.trim()).toBe("M");
    expect([app.adds, app.dels]).toEqual(["1", "1"]);
    expect(entries.get("new.py")).toMatchObject({ xy: "??", adds: "2", dels: "0" });
    expect(badgeFor(app.xy)).toBe("M");
    expect(badgeFor("??")).toBe("??");
    expect(badgeFor(" D")).toBe("D");
    expect(badgeFor("R ")).toBe("R");
  });

  it("keeps a rename's old name and stops at the limit", () => {
    const repo = dirtyRepo();
    g(repo, "mv", "app.py", "renamed.py");
    writeFileSync(join(repo, "more.py"), "m\n");
    const renamed = statusEntries(repo).find((e) => e.path === "renamed.py");
    expect(renamed).toMatchObject({ old: "app.py", adds: "1", dels: "1" });
    expect(badgeFor(renamed!.xy)).toBe("R");
    expect(statusEntries(repo, 1)).toHaveLength(1);
  });

  it("finds ignored paths and a file's diff", () => {
    const repo = dirtyRepo();
    expect(ignoredPaths(repo, ["secret.txt", "app.py"])).toEqual(new Set(["secret.txt"]));
    expect(ignoredPaths(repo, [])).toEqual(new Set());
    expect(fileDiff(repo, "app.py", "dirty")).toContain("+b = 3");
    expect(fileDiff(repo, "new.py", "untracked")).toContain("+x");
    expect(fileDiff(repo, "app.py", "committed")).toMatch(/^commit \w+ · Test · /);
    expect(fileDiff(null, "app.py", "dirty")).toBe("");
    expect(fileDiff(repo, "app.py", "none")).toBe("");
  });

  it("reads nothing outside git", () => {
    expect(statusEntries(realTempDir())).toEqual([]);
  });
});
