import { mkdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Workspace } from "@shared/workspaces";
import { g, realTempDir } from "../git/testRepo";
import { readGit } from "../git/run";
import { FileFinder } from "./findFiles";

function write(root: string, ...paths: string[]) {
  for (const path of paths) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), "x\n");
  }
}

function repo(...paths: string[]): string {
  const root = realTempDir();
  write(root, ...paths);
  g(root, "init", "-q");
  g(root, "add", "-A");
  return root;
}

const workspace = (id: string, folder: string, ...worktrees: string[]): Workspace =>
  ({ id, name: id, folders: [folder], worktrees: worktrees.map((path) => ({ path, branch: "b", source: folder })) });
const paths = (files: { path: string }[]) => files.map((f) => f.path);

describe("finding files", () => {
  it("matches names, or whole paths once a slash is typed", () => {
    const root = repo("src/settings.py", "src/app.py", "docs/settings/readme.md");
    const find = (query: string) => paths(new FileFinder().find([workspace("w", root)], query));
    expect(find("settings")).toEqual(["src/settings.py"]);
    expect(find("sett/read")).toEqual(["docs/settings/readme.md"]);
    expect(find(" ")).toEqual([]);
  });

  it("offers new files, not ignored or deleted ones, nor links that lead outside", () => {
    const outside = realTempDir();
    write(outside, "note-secret.txt");
    const root = repo("note-kept.txt", "note-gone.txt", ".gitignore");
    writeFileSync(join(root, ".gitignore"), "note-ignored.txt\n");
    write(root, "note-new.txt", "note-ignored.txt");
    unlinkSync(join(root, "note-gone.txt"));
    symlinkSync(join(outside, "note-secret.txt"), join(root, "note-link.txt"));
    expect(paths(new FileFinder().find([workspace("w", root)], "note")).sort()).toEqual(["note-kept.txt", "note-new.txt"]);
  });

  it("reads a folder outside git itself, without installed packages", () => {
    const root = realTempDir();
    write(root, "app/main.ts", "node_modules/lib/main.ts", ".cache/main.ts");
    expect(paths(new FileFinder().find([workspace("w", root)], "main"))).toEqual(["app/main.ts"]);
  });

  it("puts the folder being worked in first, and searches a worktree only then", () => {
    const one = repo("api.ts"), two = repo("api.ts"), tree = repo("api.ts");
    const all = [workspace("one", one, tree), workspace("two", two)];
    const roots = (near: string) => new FileFinder().find(all, "api", near).map((f) => f.root);
    expect(roots("")).toEqual([one, two]);
    expect(roots(two)).toEqual([two, one]);
    expect(roots(tree)).toEqual([tree, one, two]);
  });

  it("lists a folder again only after a while", () => {
    const root = repo("one.ts");
    let now = 0, runs = 0;
    const finder = new FileFinder((...args) => { runs += 1; return readGit(...args); }, () => now);
    finder.find([workspace("w", root)], "o");
    finder.find([workspace("w", root)], "on");
    expect(runs).toBe(1);
    now = 60;
    finder.find([workspace("w", root)], "one");
    expect(runs).toBe(2);
  });
});
