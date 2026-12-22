import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepo, g, realTempDir } from "../git/testRepo";
import { pieceJoins } from "./pieceJoin";
import { pieceTrees, type PieceTree } from "./pieceTrees";

const write = (dir: string, files: Record<string, string | Buffer>): void => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const read = (dir: string, path: string): string => readFileSync(join(dir, path), "utf8");
const status = (root: string): string[] => g(root, "status", "--porcelain").split("\n").filter(Boolean);

/** A project with two folders, an ignored .env file and a hook that fails every commit. */
async function setup() {
  const root = cleanRepo();
  write(root, { ".gitignore": ".env\nnode_modules/\n", "api/old.txt": "old\n", "api/move.txt": "one\ntwo\nthree\nfour\n", "ui/page.txt": "page\n" });
  g(root, "add", "-A");
  g(root, "commit", "-q", "-m", "Start");
  write(root, { ".env": "PORT=1\n" });
  const hook = join(root, ".git", "hooks", "pre-commit");
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  g(root, "config", "commit.gpgsign", "true");              // signing would fail too
  g(root, "config", "gpg.program", "/usr/bin/false");
  g(root, "config", "merge.conflictStyle", "diff3");        // a third part in every conflict, which steps aren't told of
  const head = g(root, "rev-parse", "HEAD").trim();
  const trees = pieceTrees(join(realTempDir(), "pieces"), "/home/test");
  const [api, ui] = [await trees.make(root, head, "a1-api"), await trees.make(root, head, "a1-ui")];
  return { root, head, api, ui, joins: pieceJoins() };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** Both pieces' work, committed on their branches. */
async function kept({ api, ui, joins }: Setup) {
  write(api.path, { "api/new.txt": "new\n" });
  write(ui.path, { "ui/page.txt": "better page\n" });
  return [{ id: "api", commit: (await joins.keep(api, ["api"])).commit, base: api.base }, { id: "ui", commit: (await joins.keep(ui, ["ui"])).commit, base: ui.base }];
}

describe("putting the work of steps side by side together", () => {
  it("brings new, changed, moved, deleted and binary files into the project, uncommitted", async () => {
    const s = await setup();
    const { root, head, api, ui, joins } = s;
    const binary = Buffer.from([0, 255, 1, 254, 0]);
    write(api.path, { "api/new.txt": "new\n", "api/pic.bin": binary, "node_modules/x.js": "x" });
    rmSync(join(api.path, "api/old.txt"));
    renameSync(join(api.path, "api/move.txt"), join(api.path, "api/moved.txt"));
    write(ui.path, { "ui/page.txt": "better page\n" });
    const pieces: { id: string; commit: string; base: string }[] = [];
    for (const [id, tree] of [["api", api], ["ui", ui]] as [string, PieceTree][]) {
      const k = await joins.keep(tree, [id]);
      expect(k.outside).toEqual([]);
      pieces.push({ id, commit: k.commit, base: head });
    }
    expect(status(root)).toEqual([]);                       // nothing in the project yet
    expect(await joins.put(root, "main", pieces)).toEqual({ problem: "", lasting: false, conflicts: {}, head });
    expect(status(root).sort()).toEqual(["A  api/new.txt", "A  api/pic.bin", "D  api/old.txt", "M  ui/page.txt", "R  api/move.txt -> api/moved.txt"].sort());
    expect(readFileSync(join(root, "api/pic.bin"))).toEqual(binary);
    expect([g(root, "rev-parse", "HEAD").trim(), read(root, ".env")]).toEqual([head, "PORT=1\n"]);
    for (const left of ["SQUASH_MSG", "MERGE_MSG", "MERGE_HEAD", "CHERRY_PICK_HEAD"]) expect(existsSync(join(root, ".git", left))).toBe(false);
  });

  it("commits a piece once, whatever its worker committed itself, and keeps the branch when its worktree goes", async () => {
    const { root, api, joins } = await setup();
    write(api.path, { "api/new.txt": "new\n" });
    g(api.path, "add", "-A");
    g(api.path, "commit", "-q", "--no-verify", "-m", "Mine");
    write(api.path, { "api/more.txt": "more\n" });
    const { commit } = await joins.keep(api, ["api"]);
    expect(await joins.keep(api, ["api"])).toEqual({ commit, outside: [] });
    expect(g(root, "rev-list", "--count", `${api.base}..${api.branch}`).trim()).toBe("1");
    write(api.path, { "api/late.txt": "late\n" });
    expect(await joins.drop(root, api, commit)).toBe(false);   // something in it isn't committed
    rmSync(join(api.path, "api/late.txt"));
    expect(await joins.drop(root, api, commit)).toBe(true);
    expect([existsSync(api.path), g(root, "rev-parse", api.branch).trim()]).toEqual([false, commit]);
  });

  it("commits nothing when a piece reaches files it didn't name, changed nothing or left its branch", async () => {
    const { api, ui, joins } = await setup();
    write(api.path, { "api/new.txt": "new\n", "ui/x.txt": "x\n", "package.json": "{}\n" });
    expect(await joins.keep(api, ["api"])).toEqual({ commit: "", outside: ["package.json", "ui/x.txt"] });
    expect([g(api.path, "rev-parse", "HEAD").trim(), read(api.path, "ui/x.txt")]).toEqual([api.base, "x\n"]);
    expect(await joins.keep(ui, ["ui"])).toEqual({ commit: "", outside: [] });
    g(ui.path, "switch", "-q", "-c", "other");
    await expect(joins.keep(ui, ["ui"])).rejects.toThrow("isn't on terminall/a1-ui");
  });

  it("changes nothing while the project has other changes, another branch or another history", async () => {
    const s = await setup();
    const { root, joins } = s;
    const pieces = await kept(s);
    write(root, { "ui/page.txt": "my page\n" });
    expect(await joins.put(root, "main", pieces)).toMatchObject({ problem: "the project has uncommitted changes", lasting: false });
    expect([status(root), read(root, "ui/page.txt")]).toEqual([[" M ui/page.txt"], "my page\n"]);
    g(root, "checkout", "-q", "--", "ui/page.txt");
    write(root, { "api/new.txt": "mine\n" });                // a new file of yours where a step made one
    expect((await joins.put(root, "main", pieces)).problem).toBe("the project has uncommitted changes");
    expect(read(root, "api/new.txt")).toBe("mine\n");
    rmSync(join(root, "api/new.txt"));
    g(root, "switch", "-q", "-c", "other");
    expect((await joins.put(root, "main", pieces)).problem).toContain("isn't on the branch main");
    g(root, "reset", "-q", "--hard", "HEAD~1");
    expect(await joins.put(root, "other", pieces)).toMatchObject({ problem: expect.stringContaining("no longer holds"), lasting: true });
    expect(status(root)).toEqual(["?? .env"]);              // only what was there: its ignore rule went with that commit
  });

  it("goes on from commits made meanwhile, and puts nothing in while a piece conflicts with them", async () => {
    const s = await setup();
    const { root, joins } = s;
    const pieces = await kept(s);
    write(root, { "ui/page.txt": "my page\n" });
    g(root, "commit", "-q", "--no-verify", "-am", "Mine");
    const newer = g(root, "rev-parse", "HEAD").trim();
    expect(await joins.put(root, "main", pieces)).toEqual({ problem: "", lasting: false, conflicts: { ui: ["ui/page.txt"] }, head: newer });
    expect([status(root), read(root, "ui/page.txt")]).toEqual([[], "my page\n"]);
    expect((await joins.put(root, "main", pieces.slice(0, 1))).conflicts).toEqual({});
    expect([status(root), read(root, "ui/page.txt")]).toEqual([["A  api/new.txt"], "my page\n"]);
  });

  it("merges the newer commit into the piece's own worktree, both versions in the file, and takes it once that is settled", async () => {
    const s = await setup();
    const { root, ui, joins } = s;
    const pieces = await kept(s);
    write(root, { "ui/page.txt": "my page\n", "docs.txt": "docs\n" });
    g(root, "add", "-A");
    g(root, "commit", "-q", "--no-verify", "-m", "Mine");
    const newer = g(root, "rev-parse", "HEAD").trim();
    expect(await joins.merge(ui, pieces[1].commit, newer, ["ui/page.txt"])).toEqual({ files: ["ui/page.txt"], plain: [] });
    expect(read(ui.path, "ui/page.txt")).toMatch(/^<{7} .*\nmy page\n={7}\nbetter page\n>{7} .*\n$/);
    expect([read(ui.path, "docs.txt"), status(ui.path), status(root)]).toEqual(["docs\n", [], []]);
    expect(g(root, "merge-base", "--is-ancestor", pieces[1].commit, ui.branch)).toBe("");   // its own work is still there

    const again = { ...ui, base: newer };
    const own = pieces[1].commit;
    const inBranch = () => g(root, "merge-base", "--is-ancestor", own, ui.branch);           // throws when it isn't
    const left = await joins.keep(again, ["ui"], own);
    inBranch();
    write(ui.path, { "ui/other.txt": "other\n" });
    expect(await joins.unsettled(ui, (await joins.keep(again, ["ui"], own)).commit, ["ui/page.txt"])).toEqual(["ui/page.txt"]);
    inBranch();                                             // also when what the step left can't be used
    rmSync(join(ui.path, "ui/other.txt"));
    expect(await joins.unsettled(ui, left.commit, ["ui/page.txt"])).toEqual(["ui/page.txt"]);
    write(ui.path, { "ui/page.txt": "my better page\n" });
    const settled = await joins.keep(again, ["ui"], own);
    inBranch();
    expect((await joins.keep(again, ["ui"], own)).commit).toBe(settled.commit);
    expect([settled.outside, await joins.unsettled(ui, settled.commit, ["ui/page.txt"])]).toEqual([[], []]);
    expect((await joins.put(root, "main", [pieces[0], { id: "ui", commit: settled.commit, base: newer }])).conflicts).toEqual({});
    expect([status(root), read(root, "ui/page.txt")]).toEqual([["A  api/new.txt", "M  ui/page.txt"], "my better page\n"]);
    expect(await joins.drop(root, ui, settled.commit)).toBe(true);
    expect(await joins.forget(root, ui.branch, settled.commit)).toBe(false);
    g(root, "commit", "-q", "--no-verify", "-m", "Both");
    expect(await joins.forget(root, ui.branch, settled.commit)).toBe(true);
  });

  it("leaves a conflict that no file can hold both versions of alone: a deleted file, or one that isn't text", async () => {
    const s = await setup();
    const { root, api, joins } = s;
    write(api.path, { "api/old.txt": "older\n", "api/pic.bin": Buffer.from([0, 1]), "api/move.txt": "one\n2\nthree\nfour\n" });
    const { commit } = await joins.keep(api, ["api"]);
    rmSync(join(root, "api/old.txt"));
    write(root, { "api/pic.bin": Buffer.from([0, 2]), "api/move.txt": "one\ntwo!\nthree\nfour\n" });
    g(root, "add", "-A");
    g(root, "commit", "-q", "--no-verify", "-m", "Mine");
    const { conflicts, head } = await joins.put(root, "main", [{ id: "api", commit, base: api.base }]);
    expect(conflicts.api.sort()).toEqual(["api/move.txt", "api/old.txt", "api/pic.bin"]);
    expect((await joins.merge(api, commit, head, conflicts.api)).plain.sort()).toEqual(["api/old.txt", "api/pic.bin"]);
    expect([g(api.path, "rev-parse", "HEAD").trim(), status(api.path), read(api.path, "api/old.txt")]).toEqual([commit, [], "older\n"]);
    write(api.path, { "api/late.txt": "late\n" });
    await expect(joins.merge(api, commit, head, conflicts.api)).rejects.toThrow("has changed since");
  });

  it("never finds a conflict between two pieces, as their files are apart", async () => {
    const { root, head, api, ui, joins } = await setup();
    // each deletes, moves and adds everything it may, also towards names the other uses
    renameSync(join(api.path, "api/move.txt"), join(api.path, "api/page.txt"));
    rmSync(join(api.path, "api/old.txt"));
    write(ui.path, { "ui/move.txt": "one\ntwo\nthree\nfour!\n", "ui/old.txt": "old\n" });
    rmSync(join(ui.path, "ui/page.txt"));
    const pieces = [{ id: "api", commit: (await joins.keep(api, ["api"])).commit, base: head }, { id: "ui", commit: (await joins.keep(ui, ["ui"])).commit, base: head }];
    expect((await joins.put(root, "main", pieces)).conflicts).toEqual({});
    expect([existsSync(join(root, "ui/page.txt")), read(root, "ui/move.txt"), read(root, "api/page.txt")]).toEqual([false, "one\ntwo\nthree\nfour!\n", "one\ntwo\nthree\nfour\n"]);
  });

  it("knows work it had already put in, and never takes your later change for it", async () => {
    const s = await setup();
    const { root, joins } = s;
    const pieces = await kept(s);
    await joins.put(root, "main", pieces);
    const before = status(root);
    expect((await joins.put(root, "main", pieces)).problem).toBe("");
    expect(status(root)).toEqual(before);
    write(root, { "api/new.txt": "changed\n" });
    expect((await joins.put(root, "main", pieces)).problem).toBe("the project has uncommitted changes");
  });

  it("deletes a piece's branch only once the project's work is committed", async () => {
    const s = await setup();
    const { root, head, api, joins } = s;
    const pieces = await kept(s);
    await joins.put(root, "main", pieces);
    await joins.drop(root, api, pieces[0].commit);
    const [{ commit }] = pieces;
    expect(await joins.forget(root, api.branch, commit)).toBe(false);
    g(root, "stash", "-q");                                 // put aside, while other work is committed
    write(root, { "other.txt": "other\n" });
    g(root, "add", "other.txt");
    g(root, "commit", "-q", "--no-verify", "-m", "Other");
    expect(await joins.forget(root, api.branch, commit)).toBe(false);
    g(root, "stash", "pop", "-q", "--index");
    g(root, "commit", "-q", "--no-verify", "-m", "Both");
    g(root, "update-ref", `refs/heads/${api.branch}`, head);
    expect(await joins.forget(root, api.branch, commit)).toBe(false);   // the branch isn't where terminALL left it
    g(root, "update-ref", `refs/heads/${api.branch}`, commit);
    expect(await joins.forget(root, api.branch, commit)).toBe(true);
    expect(g(root, "branch", "--list", api.branch).trim()).toBe("");
  });
});
