import { describe, expect, it } from "vitest";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { branchChoices, commitPlan, pickRepo, splitChanges, syncLabels, titleFromBranch } from "./sourceControlLogic";

const file = (path: string, staged: boolean, unstaged: boolean): GitFileRow => ({ path, old: null, badge: "M", adds: "1", dels: "0", staged, unstaged });
const repo = (id: string, files: GitFileRow[] = []): GitRepoRow => ({
  id, name: id, root: `/u/${id}`, path: `~/${id}`, branch: "main", upstream: "origin/main", ahead: 0, behind: 0, github: null, origin: true, files, more: 0,
});

describe("the source control view", () => {
  it("shows the repository chosen before, else the first with changes, else the first", () => {
    const repos = [repo("a"), repo("b", [file("x", false, true)])];
    expect(pickRepo(repos, "a")?.id).toBe("a");
    expect(pickRepo(repos, "gone")?.id).toBe("b");
    expect(pickRepo([repo("a")], null)?.id).toBe("a");
    expect(pickRepo([], null)).toBeNull();
  });

  it("splits the changes into staged and not, a partly staged file in both", () => {
    const { staged, changes } = splitChanges([file("a", true, false), file("b", false, true), file("c", true, true)]);
    expect(staged.map((f) => f.path)).toEqual(["a", "c"]);
    expect(changes.map((f) => f.path)).toEqual(["b", "c"]);
  });

  it("commits what is staged, or every change when nothing is", () => {
    expect(commitPlan("main", 2, 5)).toEqual({ label: "Commit to main", all: false, ready: true });
    expect(commitPlan("main", 0, 3)).toEqual({ label: "Commit all to main", all: true, ready: true });
    expect(commitPlan(null, 0, 0)).toEqual({ label: "Commit", all: true, ready: false });
  });

  it("lists local branches, then origin's not checked out", () => {
    expect(branchChoices({ current: "main", local: ["main", "x"], remote: ["y"], base: "main" })).toEqual([
      { value: "main", label: "main", group: "Local" }, { value: "x", label: "x", group: "Local" },
      { value: "y", label: "origin/y", group: "On origin" },
    ]);
  });

  it("makes a pull request's first title from its branch", () => {
    expect(titleFromBranch("feature/add-login")).toBe("Add login");
    expect(titleFromBranch("fix_rate_limit")).toBe("Fix rate limit");
    expect(titleFromBranch("x/")).toBe("");
  });

  it("says what pull and push do, and publishes a branch with no upstream", () => {
    expect(syncLabels({ ahead: 2, behind: 1, upstream: "origin/main", branch: "main", origin: true }))
      .toEqual({ pull: "Pull 1", push: "Push 2", canPull: true, canPush: true });
    expect(syncLabels({ ahead: 0, behind: 0, upstream: null, branch: "topic", origin: true }))
      .toEqual({ pull: "Pull", push: "Publish branch", canPull: false, canPush: true });
    expect(syncLabels({ ahead: 1, behind: 0, upstream: null, branch: "main", origin: false }))
      .toMatchObject({ canPull: false, canPush: false });
  });
});
