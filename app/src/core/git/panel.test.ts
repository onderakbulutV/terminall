import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { GitPanel, repoId, reposIn } from "./panel";
import { githubSlug, lastFetch, parseBranch, repoInfo } from "./repoInfo";
import { GitRoots } from "./root";
import { cleanRepo, dirtyRepo, g, realTempDir } from "./testRepo";

const panelOf = (folders: string[], sessionFolders: string[] = [], home = "/private") =>
  new GitPanel({ folders: () => folders, sessionFolders: () => sessionFolders, git: new GitRoots(home) });

describe("the Git panel's repositories", () => {
  it("reads a branch, its upstream and how far apart they are", () => {
    expect(parseBranch("# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n"))
      .toEqual({ branch: "main", upstream: "origin/main", ahead: 2, behind: 1 });
    expect(parseBranch("# branch.oid abc\n# branch.head (detached)\n")).toEqual({ branch: null, upstream: null, ahead: 0, behind: 0 });
  });

  it("knows a GitHub origin in every form, and no other host", () => {
    expect(githubSlug("https://github.com/acme/api.git")).toBe("acme/api");
    expect(githubSlug("https://user@github.com/acme/api")).toBe("acme/api");
    expect(githubSlug("git@github.com:acme/my.site.git\n")).toBe("acme/my.site");
    expect(githubSlug("ssh://git@github.com/acme/api.git")).toBe("acme/api");
    expect(githubSlug("git@gitlab.com:acme/api.git")).toBeNull();
    expect(githubSlug("https://github.com.evil.example/acme/api")).toBeNull();
  });

  it("reads a real repository's branch and origin", () => {
    const root = cleanRepo();
    g(root, "remote", "add", "origin", "git@github.com:acme/r.git");
    expect(repoInfo(root)).toEqual({ branch: "main", upstream: null, ahead: 0, behind: 0, github: "acme/r", origin: true, fetched: null });
  });

  it("knows when a repository last fetched", () => {
    const root = cleanRepo();
    const remote = join(dirname(root), "remote.git");
    g(dirname(root), "init", "-q", "--bare", "-b", "main", remote);
    g(root, "remote", "add", "origin", remote);
    g(root, "push", "-q", "origin", "main");
    expect(lastFetch(root)).toBeNull();
    const before = Date.now() - 2000;
    g(root, "fetch", "-q", "origin");
    expect(lastFetch(root)).toBeGreaterThan(before);
  });

  it("finds a workspace folder that is a repository, or the repositories right inside it", () => {
    const one = cleanRepo();
    expect(reposIn(one)).toEqual([one]);
    const parent = dirname(one);
    mkdirSync(join(parent, "plain"));
    expect(reposIn(parent)).toEqual([one]);
    expect(reposIn(join(parent, "missing"))).toEqual([]);
  });

  it("lists each repository once, with its changes, from workspaces and sessions", () => {
    const root = dirtyRepo();
    mkdirSync(join(root, "src"));
    const view = panelOf([root], [join(root, "src")]).view();
    expect(view.repos).toHaveLength(1);
    const repo = view.repos[0];
    expect(repo.id).toBe(repoId(root));
    expect(repo.branch).toBe("main");
    expect(repo.files.map((f) => [f.badge, f.path])).toEqual([["M", "app.py"], ["??", "new.py"]]);
    expect(repo.files[0]).toMatchObject({ adds: "1", dels: "1" });
  });

  it("shows a listed file's diff, and nothing outside the list", () => {
    const root = dirtyRepo();
    const panel = panelOf([root]);
    const { repos } = panel.view();
    const diff = panel.file(repos[0].id, "app.py");
    expect(diff.lines.some((l) => l.kind === "add" && l.text === "+b = 3")).toBe(true);
    expect(panel.file(repos[0].id, "new.py").lines.some((l) => l.text === "+x")).toBe(true);
    expect(() => panel.file(repos[0].id, "../../etc/passwd")).toThrow("no changes");
    expect(() => panel.file("nope", "app.py")).toThrow("isn't in the Git panel");
  });

  it("forgets a repository's id once it is no longer listed", () => {
    const root = dirtyRepo();
    const folders = [root];
    const panel = panelOf(folders);
    const id = panel.view().repos[0].id;
    folders.pop();
    panel.view();
    expect(() => panel.file(id, "app.py")).toThrow("isn't in the Git panel");
  });

  it("notices a repository made after the folder was first looked at", () => {
    const folder = realTempDir();
    writeFileSync(join(folder, "a.txt"), "a\n");
    const panel = panelOf([folder]);
    expect(panel.view().repos).toEqual([]);
    g(folder, "init", "-q", "-b", "main");
    expect(panel.view().repos.map((r) => r.files.map((f) => f.path))).toEqual([["a.txt"]]);
  });
});
