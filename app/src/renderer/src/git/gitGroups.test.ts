import { describe, expect, it } from "vitest";
import type { GitRepoRow } from "@shared/git";
import { aheadBehind, branchText, groupRepos, isOpen, splitPath } from "./gitGroups";

const repo = (name: string, root: string, files = 0): GitRepoRow => ({
  id: name, name, root, path: root, branch: "main", upstream: null, ahead: 0, behind: 0, github: null,
  files: Array.from({ length: files }, (_, i) => ({ path: `f${i}`, old: null, badge: "M", adds: "1", dels: "0" })), more: 0,
});

describe("the Git panel's layout", () => {
  it("puts each repository under the workspace holding it, in the workspaces' order, and the rest under Other", () => {
    const workspaces = [
      { id: "w1", name: "Web", folders: ["/u/web"] },
      { id: "w2", name: "Empty", folders: ["/u/empty"] },
      { id: "w3", name: "Api", folders: ["/u/api"] },
    ];
    const groups = groupRepos([repo("site", "/u/web/site"), repo("api", "/u/api"), repo("tool", "/u/tool")], workspaces);
    expect(groups.map((g) => [g.name, g.repos.map((r) => r.name)])).toEqual([["Web", ["site"]], ["Api", ["api"]], ["Other", ["tool"]]]);
  });

  it("says how far a branch is from its upstream", () => {
    expect(aheadBehind({ ahead: 2, behind: 1 })).toBe("↑2 ↓1");
    expect(aheadBehind({ ahead: 0, behind: 3 })).toBe("↓3");
    expect(aheadBehind({ ahead: 0, behind: 0 })).toBe("");
    expect(branchText({ branch: null })).toBe("detached");
  });

  it("splits a path into the file's name and its folder", () => {
    expect(splitPath("src/core/app.ts")).toEqual(["app.ts", "src/core"]);
    expect(splitPath("README.md")).toEqual(["README.md", ""]);
  });

  it("opens the repositories with changes, unless one was opened or closed by hand", () => {
    expect(isOpen(repo("a", "/a", 2), new Map())).toBe(true);
    expect(isOpen(repo("b", "/b"), new Map())).toBe(false);
    expect(isOpen(repo("a", "/a", 2), new Map([["a", false]]))).toBe(false);
  });
});
