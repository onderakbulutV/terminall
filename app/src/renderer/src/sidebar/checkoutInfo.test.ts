import { describe, expect, it } from "vitest";
import type { GitRepoRow } from "@shared/git";
import { changeCount, repoAt } from "./checkoutInfo";

const repo = (root: string, over: Partial<GitRepoRow> = {}): GitRepoRow => ({ id: root, name: root, root, path: root, branch: "main",
  upstream: null, ahead: 0, behind: 0, github: null, origin: false, fetched: null, files: [], more: 0, ...over });
const file = (adds: string | null, dels: string | null) => ({ path: "a", old: null, badge: "M", adds, dels, staged: false, unstaged: true });

describe("checkout info", () => {
  it("finds the deepest repository holding a folder, with or without /private before a temp folder", () => {
    const repos = [repo("/code"), repo("/code/api"), repo("/private/var/folders/x/demo")];
    expect(repoAt("/code/api/web", repos)?.root).toBe("/code/api");
    expect(repoAt("/var/folders/x/demo", repos)?.root).toBe("/private/var/folders/x/demo");
    expect(repoAt("/elsewhere", repos)).toBeNull();
  });

  it("sums a checkout's changes, and shows nothing when it has none", () => {
    expect(changeCount(repo("/a", { files: [file("40", "10"), file("8", "2"), file("-", "-")], ahead: 2 }))).toEqual({ adds: 48, dels: 12 });
    expect(changeCount(repo("/a", { behind: 1 }))).toBeNull();
    expect(changeCount(null)).toBeNull();
  });
});

