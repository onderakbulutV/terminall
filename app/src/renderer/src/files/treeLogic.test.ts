import { describe, expect, it } from "vitest";
import type { GitRepoRow } from "@shared/git";
import type { Workspace } from "@shared/workspaces";
import { changesUnder, rootFor, rootsOf } from "./treeLogic";

const api: Workspace = { id: "api", name: "acme-api", folders: ["/code/acme-api"],
  worktrees: [{ path: "/code/acme-api-keys", branch: "keys", source: "/code/acme-api" }] };
const repo = (root: string, files: [string, string][]): GitRepoRow => ({ id: root, name: root, root, path: root, branch: "main", upstream: null,
  ahead: 0, behind: 0, github: null, origin: false, fetched: null, more: 0,
  files: files.map(([path, badge]) => ({ path, badge, old: null, adds: "1", dels: "0", staged: false, unstaged: true })) });

describe("file tree", () => {
  it("lists every folder and worktree of the workspaces", () => {
    expect(rootsOf([api])).toEqual([{ workspace: "api", root: "/code/acme-api" }, { workspace: "api", root: "/code/acme-api-keys" }]);
  });

  it("starts at the folder or worktree the shown tab works in", () => {
    expect(rootFor("/code/acme-api-keys/src", [api])).toEqual({ workspace: "api", root: "/code/acme-api-keys" });
    expect(rootFor("/elsewhere", [api])).toEqual({ workspace: "api", root: "/code/acme-api" });
    expect(rootFor(undefined, [])).toBeNull();
  });

  it("marks changed and new files, and the folders holding them", () => {
    const changes = changesUnder("/code/acme-api", repo("/code/acme-api", [["src/app.py", "M"], ["src/new/keys.py", "??"], ["old.txt", "D"]]));
    expect(Object.fromEntries(changes)).toEqual({ "src/app.py": "changed", "src/new/keys.py": "new", "src/new": "changed", src: "changed" });
  });

  it("reads a sub-folder's changes from its repository", () => {
    const changes = changesUnder("/private/var/x/mono/web", repo("/private/var/x/mono", [["web/index.ts", "M"], ["api/x.ts", "M"]]));
    expect(Object.fromEntries(changes)).toEqual({ "index.ts": "changed" });
  });
});
