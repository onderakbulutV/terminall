import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChangedFile } from "../git/changes";
import { changeView } from "../git/changesView";
import { GitRoots } from "../git/root";
import { recentEdits } from "../git/sessionRepos";
import { dirtyRepo, g, realTempDir } from "../git/testRepo";
import { fakeSession } from "../git/testSessions";
import { ChangeLists, type ChangesContext } from "./changes";

const now = 1_800_000_000;

/** A dirty repository, a session working in it that edited app.py and a file outside git, and the context. */
function setup() {
  const repo = dirtyRepo();
  const outside = join(realTempDir(), "notes.md");
  writeFileSync(outside, "one\ntwo\n");
  const git = new GitRoots(dirname(repo));
  const session = fakeSession({ sid: "s1", name: "api", cwd: repo, edits: [[now - 10, join(repo, "app.py")], [now - 5, outside]] });
  const ctx: ChangesContext = { sessions: [session], git, now, edits: (limit) => recentEdits([session], { limit }) };
  return { repo, outside, ctx };
}

describe("the git changes list", () => {
  it("groups the selected session's files by repository and folder, with ids to open them by", () => {
    const { repo, ctx } = setup();
    const view = new ChangeLists().list({ sid: "s1", all: false }, ctx);
    expect(view.title).toBe("Git changes · api · 2 uncommitted · 3 files");
    expect(view.repos.map((r) => [r.name, r.uncommitted, r.committed])).toEqual([[basename(repo), 2, 0], [null, 0, 1]]);
    const files = view.repos[0].folders[0].files;
    expect(view.repos[0].folders[0].name).toBe("./");
    expect(files.map((f) => [f.badge, f.name, f.adds, f.dels, f.by, f.id])).toEqual([
      ["M", "app.py", "1", "1", "api", "1:0"], ["??", "new.py", "2", "0", "", "1:1"]]);
    expect(view.repos[1].folders[0].files[0]).toMatchObject({ badge: "·", name: "notes.md", by: "api" });
    expect(view.empty).toBe("");
  });

  it("covers every open session with `all`, and nothing without a selection", () => {
    const { ctx } = setup();
    const lists = new ChangeLists();
    expect(lists.list({ sid: null, all: true }, ctx).title).toBe("Git changes · all open sessions · 2 uncommitted · 3 files");
    const none = lists.list({ sid: null, all: false }, ctx);
    expect(none).toMatchObject({ title: "Git changes · ? · 0 uncommitted · 0 files", repos: [],
      empty: "No changed files in this scope  (t: all repos)" });
  });

  it("shows a file of the last list by its id, and refuses an id of an older list", () => {
    const { ctx } = setup();
    const lists = new ChangeLists();
    lists.list({ sid: "s1", all: false }, ctx);
    const change = lists.show("1:0", ctx.git.home);
    expect(change.title).toMatch(/^M app\.py {2}· {2}⎇ /);
    expect(change.lines.filter((l) => l.kind === "add" || l.kind === "del").map((l) => [l.kind, l.text])).toEqual([
      ["del", "-b = 2"], ["add", "+b = 3"]]);
    lists.list({ sid: "s1", all: false }, ctx);
    expect(() => lists.show("1:0", ctx.git.home)).toThrow("That file is no longer in the list — press t or reopen the view");
  });
});

describe("one file", () => {
  it("shows a file outside git as its contents", () => {
    const { outside } = setup();
    const f: ChangedFile = { root: null, rel: outside, abs: outside, badge: "·", kind: "none", adds: null, dels: null, by: "", old: null };
    const view = changeView(f, "/nowhere");
    expect(view.note).toBe("");
    expect(view.lines).toEqual([{ kind: "src", old: null, new: 1, text: "one" }, { kind: "src", old: null, new: 2, text: "two" }]);
  });

  it("says when a committed file has no recent change, and when a file can't be read", () => {
    const f: ChangedFile = { root: null, rel: "/nowhere/x.py", abs: "/nowhere/x.py", badge: "·", kind: "none", adds: null,
      dels: null, by: "", old: null };
    expect(changeView(f, "/nowhere").note).toBe("(could not read: No such file or directory)");
    expect(changeView({ ...f, root: "/r", kind: "committed", badge: "✓" }, "/nowhere", "").note)
      .toBe("No change to this file found in recent commits — current contents: (could not read: No such file or directory)");
    expect(changeView({ ...f, root: "/r", kind: "dirty", badge: "M" }, "/nowhere", "").note).toBe("(no differences)");
  });
});

describe("two sessions' changes side by side", () => {
  it("lists each session's files, and both lists' files can be shown", () => {
    const home = realTempDir();
    const sessions = ["acme-api", "docs-site"].map((name, i) => {
      const root = join(home, "code", name);
      mkdirSync(root, { recursive: true });
      g(root, "init", "-q", "-b", "main");
      const file = i === 0 ? "a.py" : "b.py";
      writeFileSync(join(root, file), "x = 1\n");
      g(root, "add", "-A");
      g(root, "commit", "-q", "-m", "init");
      writeFileSync(join(root, file), "x = 2\n");
      return fakeSession({ sid: `s${i + 1}`, name, cwd: root, edits: [] });
    });
    const git = new GitRoots(home);
    const ctx: ChangesContext = { sessions, git, now, edits: (limit) => recentEdits(sessions, { limit }) };
    const lists = new ChangeLists();
    const pair = lists.pair("s1", "s2", ctx);
    const names = (view: typeof pair.left) => view.repos.flatMap((r) => r.folders.flatMap((f) => f.files.map((x) => x.name)));
    expect(names(pair.left)).toEqual(["a.py"]);
    expect(names(pair.right)).toEqual(["b.py"]);
    const left = pair.left.repos[0].folders[0].files[0].id, right = pair.right.repos[0].folders[0].files[0].id;
    expect(left).not.toBe(right);
    expect(lists.show(left, home).name).toBe("a.py");
    expect(lists.show(right, home).name).toBe("b.py");
  });
});
