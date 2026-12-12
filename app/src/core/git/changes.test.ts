import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { changedFileDiff, collectChanges, groupChanges, isUncommitted, type ChangedFile, type ScopedEdit } from "./changes";
import { GitRoots } from "./root";
import { scopeForAll, scopeForSession, scopeForTerminal } from "./scope";
import { recentEdits } from "./sessionRepos";
import { cleanRepo, dirtyRepo } from "./testRepo";
import { fakeSession } from "./testSessions";

const now = 1_800_000_000;
const edit = (ts: number, path: string, by: string): ScopedEdit => ({ ts, path, tool: "Edit", by });

describe("collectChanges", () => {
  it("lists uncommitted changes first, then edited files that are committed, ignored or outside git", () => {
    const repo = dirtyRepo();
    writeFileSync(join(repo, "secret.txt"), "s\n");
    const roots = new GitRoots(dirname(repo));
    const files = collectChanges([repo], [
      edit(now - 50, join(repo, "app.py"), "first"),
      edit(now - 10, join(repo, "app.py"), "api"),         // the latest editor wins
      edit(now - 40, join(repo, ".gitignore"), "api"),
      edit(now - 30, join(repo, "secret.txt"), "web"),
      edit(now - 20, join(repo, "deleted.py"), "api"),     // gone from a repository: left out
      edit(now - 15, "/elsewhere/notes.md", "web"),
      edit(now - 5, "/tmp/claude-9/scratch.txt", "api"),
    ], roots);
    const byRel = Object.fromEntries(files.map((f) => [f.rel, [f.badge, f.kind, f.by]]));
    expect(byRel).toEqual({
      "app.py": ["M", "dirty", "api"],
      "new.py": ["??", "untracked", ""],
      ".gitignore": ["✓", "committed", "api"],
      "secret.txt": ["⊘", "none", "web"],
      "/elsewhere/notes.md": ["·", "none", "web"],
    });
    expect(files.slice(0, 2).every(isUncommitted)).toBe(true);
    const app = files.find((f) => f.rel === "app.py")!;
    expect(app).toMatchObject({ root: repo, abs: join(repo, "app.py"), adds: "1", dels: "1" });
    expect(changedFileDiff(app)).toContain("+b = 3");
    expect(changedFileDiff(files.find((f) => f.rel === ".gitignore")!)).toContain("+secret.txt");
    expect(changedFileDiff(files.find((f) => f.rel === "secret.txt")!)).toBe("");
  });
});

describe("groupChanges", () => {
  const file = (root: string | null, rel: string, kind: ChangedFile["kind"]): ChangedFile =>
    ({ root, rel, abs: root ? `${root}/${rel}` : rel, badge: "M", kind, adds: null, dels: null, by: "", old: null });

  it("puts repositories with more uncommitted changes first and files outside git last, by folder and name", () => {
    const groups = groupChanges([
      file(null, "/Users/test/notes/a.md", "none"),
      file("/r/quiet", "b.py", "committed"),
      file("/r/busy", "src/z.py", "dirty"),
      file("/r/busy", "a.py", "untracked"),
      file("/r/busy", "src/b.py", "dirty"),
      file("/r/aaa", "x.py", "committed"),
    ], "/Users/test");
    expect(groups.map(([root, folders]) => [root, folders.map(([folder, fs]) => [folder, fs.map((f) => f.rel)])])).toEqual([
      ["/r/busy", [["", ["a.py"]], ["src", ["src/b.py", "src/z.py"]]]],
      ["/r/aaa", [["", ["x.py"]]]],
      ["/r/quiet", [["", ["b.py"]]]],
      ["", [["~/notes", ["/Users/test/notes/a.md"]]]],
    ]);
  });
});

describe("change scopes", () => {
  it("covers a session's folder, the folders it touched recently and the files it edited", () => {
    const own = cleanRepo(), touched = cleanRepo(), edited = cleanRepo(), stale = cleanRepo();
    mkdirSync(join(edited, "pkg"));
    const roots = new GitRoots(dirname(dirname(own)));
    const s = fakeSession({ sid: "a", name: "api", cwd: own,
      dirs: [[touched, now - 60], [stale, now - 49 * 3600]], edits: [[now - 30, join(edited, "pkg", "m.py")]] });
    const other = fakeSession({ sid: "b", name: "web", edits: [[now - 20, "/elsewhere/x.py"]] });
    const edits = recentEdits([s, other], { limit: 400 });
    const scope = scopeForSession(s, edits, roots, now);
    expect(scope.label).toBe("api");
    expect(scope.roots).toEqual(new Set([own, touched, edited]));
    expect(scope.edits).toEqual([{ ts: now - 30, path: join(edited, "pkg", "m.py"), tool: "Edit", by: "api" }]);

    const all = scopeForAll([s, other], edits, roots, now);
    expect(all.label).toBe("all open sessions");
    expect(all.roots).toEqual(new Set([own, touched]));
    expect(all.edits.map((e) => e.by)).toEqual(["web", "api"]);
  });

  it("covers a terminal's repository", () => {
    const repo = cleanRepo();
    const roots = new GitRoots(dirname(dirname(repo)));
    expect(scopeForTerminal("build", repo, roots)).toEqual({ label: "⌨ build", roots: new Set([repo]), edits: [] });
    expect(scopeForTerminal("build", "", roots).roots.size).toBe(0);
  });
});
