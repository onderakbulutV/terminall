import { describe, expect, it } from "vitest";
import type { GitFileRow, GitRepoRow } from "@shared/git";
import { fetchedText, messagePlaceholder, pickRepo, primaryAction, splitChanges, titleFromBranch } from "./sourceControlLogic";

const file = (path: string, staged: boolean, unstaged: boolean): GitFileRow => ({ path, old: null, badge: "M", adds: "1", dels: "0", staged, unstaged });
const repo = (id: string, files: GitFileRow[] = []): GitRepoRow => ({
  id, name: id, root: `/u/${id}`, path: `~/${id}`, branch: "main", upstream: "origin/main", ahead: 0, behind: 0, github: null, origin: true, fetched: null, files, more: 0,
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

  it("shows Commit while there are changes, else Sync Changes, Publish Branch, or nothing to do", () => {
    const branch = { branch: "main", upstream: "origin/main", origin: true, ahead: 0, behind: 0 };
    expect(primaryAction(branch, 2, 5, "Fix it")).toMatchObject({ kind: "commit", enabled: true, all: false });
    expect(primaryAction(branch, 0, 3, "Fix it")).toMatchObject({ kind: "commit", enabled: true, all: true, title: "Nothing is staged: commits every change on main" });
    expect(primaryAction(branch, 0, 3, " ")).toMatchObject({ kind: "commit", enabled: false });
    expect(primaryAction({ ...branch, ahead: 2, behind: 1 }, 0, 0, "")).toMatchObject({ kind: "sync", label: "Sync Changes 1↓ 2↑" });
    expect(primaryAction({ ...branch, upstream: null }, 0, 0, "")).toMatchObject({ kind: "publish", label: "Publish Branch" });
    expect(primaryAction(branch, 0, 0, "")).toMatchObject({ kind: "commit", enabled: false });
    expect(primaryAction({ ...branch, origin: false, ahead: 3 }, 0, 0, "")).toMatchObject({ kind: "commit", enabled: false });
    expect(messagePlaceholder("main")).toBe("Message (⌘Enter to commit on “main”)");
  });


  it("makes a pull request's first title from its branch", () => {
    expect(titleFromBranch("feature/add-login")).toBe("Add login");
    expect(titleFromBranch("fix_rate_limit")).toBe("Fix rate limit");
    expect(titleFromBranch("x/")).toBe("");
  });

  it("says when a repository last fetched", () => {
    const now = Date.parse("2026-12-14T12:00:00Z");
    expect(fetchedText(now - 5 * 60_000, now)).toBe("Fetched 5m ago");
    expect(fetchedText(now, now)).toBe("Fetched just now");
    expect(fetchedText(null, now)).toBe("Never fetched");
  });
});
