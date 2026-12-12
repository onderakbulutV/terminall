import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { writeFileAtomic } from "../config/files";
import { tempDir } from "../testing/fixtures";
import { Tags } from "./tags";

const T1 = "019b0000-0000-7000-8000-000000000001";        // a made-up Codex thread id
const START = "20260101090000";
let dir: string;
let path: string;

beforeEach(() => {
  dir = tempDir();
  path = join(dir, "session-tags.json");
});

describe("the tag file", () => {
  it("creates, renames and deletes tags, and keeps names unique", () => {
    const t = new Tags(path);
    const release = t.create("  release  ");
    expect(release.error).toBe("");
    expect(release.tag!.name).toBe("release");
    expect(t.create("Release")).toEqual({ tag: null, error: "There is already a tag called “release”." });
    expect(t.create("   ").error).toBe("A tag needs a name.");
    expect(t.create("x".repeat(33)).error).toBe("Keep tag names to 32 characters.");
    const dev = t.create("developer").tag!;
    expect(t.rename(release.tag!.id, "DEVELOPER")).toBe("There is already a tag called “developer”.");
    expect(t.rename(release.tag!.id, "Release")).toBe("");                   // its own name in another case is fine
    expect(t.rename("t00000000", "x")).toBe("That tag no longer exists.");
    expect(t.catalog().map((x) => x.name)).toEqual(["Release", "developer"]);
    expect(t.delete(dev.id)).toEqual({ removed: 0, error: "" });
    expect(t.delete(dev.id)).toEqual({ removed: 0, error: "That tag no longer exists." });
  });

  it("puts several tags on one session and one tag on several sessions", () => {
    const t = new Tags(path);
    const release = t.create("release").tag!;
    const dev = t.create("developer").tag!;
    expect(t.assign("claude:a", [dev.id, release.id], true)).toBe("");
    expect(t.assign("claude:b", [dev.id], true)).toBe("");
    expect(t.assign("claude:b", [dev.id, dev.id], true)).toBe("");          // the same list again: nothing changes
    expect(t.labels()).toEqual({ "claude:a": ["release", "developer"], "claude:b": ["developer"] });
    expect(Object.fromEntries(t.catalog().map((x) => [x.name, x.count]))).toEqual({ release: 1, developer: 2 });
    expect(t.assign("claude:a", [release.id], true)).toBe("");              // developer off the first session only
    expect(t.labels()).toEqual({ "claude:a": ["release"], "claude:b": ["developer"] });
    expect(t.assign("claude:a", ["t12345678"], true)).toMatch(/^A tag in the list was deleted/);
    expect(t.assign("", [release.id], true)).toBe("This row can't have tags.");
    expect(t.chips()["claude:a"]).toEqual([[release.id, "release"]]);
    expect(t.of("claude:b")).toEqual([dev.id]);
  });

  it("shows a rename everywhere and takes a deleted tag off every session", () => {
    const t = new Tags(path);
    const release = t.create("release").tag!;
    const dev = t.create("developer").tag!;
    t.assign("claude:shown", [release.id, dev.id], true);
    t.assign("codex:" + T1, [release.id], true);                             // a closed thread, not on the dashboard
    t.assign("shell:ttys004:812", [release.id], false);                      // kept in memory only
    expect(t.rename(release.id, "release-ready")).toBe("");
    expect(t.labels()["codex:" + T1]).toEqual(["release-ready"]);
    expect(t.delete(release.id)).toEqual({ removed: 3, error: "" });
    expect(t.labels()).toEqual({ "claude:shown": ["developer"] });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, tags: [{ id: dev.id, name: "developer" }],
      sessions: { "claude:shown": [dev.id] } });
  });

  it("saves and reads back tags, but not memory-only owners", () => {
    const t = new Tags(path);
    const release = t.create("release").tag!;
    t.assign("claude:a", [release.id], true);
    t.assign("shell:ttys004:812", [release.id], false);
    const again = new Tags(path);
    expect(again.problems).toEqual([]);
    expect(again.labels()).toEqual({ "claude:a": ["release"] });
    expect(again.catalog()).toEqual([{ id: release.id, name: "release", count: 1 }]);
  });

  it("has no tags without a file, and writes nothing until a change", () => {
    const t = new Tags(path);
    expect(t.catalog()).toEqual([]);
    expect(t.problems).toEqual([]);
    expect(existsSync(path)).toBe(false);
  });

  it("keeps an unreadable file aside and starts empty", () => {
    writeFileSync(path, "{ not json");
    const t = new Tags(path);
    const aside = readdirSync(dir).filter((p) => p.startsWith("session-tags.unreadable-"));
    expect(t.catalog()).toEqual([]);
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dir, aside[0]), "utf8")).toBe("{ not json");
    expect(t.problems[0]).toContain("kept as session-tags.unreadable-");
    t.create("release");                                                     // saving works again, the old file stays
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(dir, aside[0]))).toBe(true);
  });

  it("never overwrites a file from a newer terminALL", () => {
    writeFileSync(path, JSON.stringify({ version: 9, tags: [] }));
    const t = new Tags(path);
    expect(t.problems[0]).toContain("newer terminALL");
    t.create("release");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 9, tags: [] });
  });

  it("skips bad entries and drops unknown tags", () => {
    writeFileSync(path, JSON.stringify({ version: 1, tags: [
      { id: "t00000001", name: "release" }, { id: "t00000002", name: "RELEASE" }, { id: "bad", name: "x" },
      { id: "t00000003", name: "" }],
      sessions: { "claude:a": ["t00000001", "t00000009"], "claude:b": ["t00000009"], "": ["t00000001"] } }));
    const t = new Tags(path);
    expect(t.catalog().map((x) => x.name)).toEqual(["release"]);
    expect(t.problems).toHaveLength(3);
    expect(t.labels()).toEqual({ "claude:a": ["release"] });
  });

  it("changes nothing when a write fails", () => {
    let full = false;
    const write = (p: string, text: string) => writeFileAtomic(p, text, full ? () => {
      throw Object.assign(new Error("ENOSPC: no space left on device, rename 'a' -> 'b'"), { code: "ENOSPC" });
    } : undefined);
    const t = new Tags(path, { write });
    const release = t.create("release").tag!;
    t.assign("claude:a", [release.id], true);
    full = true;
    expect(t.rename(release.id, "shipped")).toMatch(/^Couldn't save the tags: No space left on device/);
    expect(t.delete(release.id)).toEqual({ removed: 0, error: "Couldn't save the tags: No space left on device. Nothing was changed." });
    expect(t.create("developer").tag).toBeNull();
    expect(t.labels()).toEqual({ "claude:a": ["release"] });
    expect(t.catalog()).toHaveLength(1);
    expect(readdirSync(dir).filter((p) => p.startsWith(".session-tags-"))).toEqual([]);   // no temporary file left
  });

  it("moves a window's tags to its thread and drops exited ones", () => {
    const t = new Tags(path);
    const release = t.create("release").tag!;
    const dev = t.create("developer").tag!;
    t.assign("codex:" + T1, [dev.id], true);
    t.assign("codex-run:4100:" + START, [release.id], true);
    expect(t.adopt("codex-run:4100:" + START, "codex:" + T1)).toBe("");
    expect(t.labels()).toEqual({ ["codex:" + T1]: ["release", "developer"] });
    t.assign("shell:ttys004:812:" + START, [dev.id], true);
    expect(t.forget(["shell:ttys004:812:" + START])).toBe("");
    expect(t.labels()).toEqual({ ["codex:" + T1]: ["release", "developer"] });
    expect(t.owners()).toEqual(["codex:" + T1]);
  });

  it("matches names regardless of case, as Python's casefold", () => {
    const t = new Tags(null);
    t.create("Straße");
    expect(t.create("STRASSE").error).toContain("already a tag");
    expect(t.create("ılık").error).toBe("");                                 // Turkish dotless ı isn't i
    expect(t.create("ilik").error).toBe("");
  });
});
