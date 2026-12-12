import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { GitRoots } from "./root";
import { dirtyRepo } from "./testRepo";

describe("GitRoots", () => {
  it("walks up to the repository but stays inside the home folder", () => {
    const repo = dirtyRepo();
    const deep = join(repo, "sub", "dir");
    expect(new GitRoots("/Users/test").rootOf(deep)).toBeNull();      // outside the home folder: never searched
    expect(new GitRoots(dirname(repo)).rootOf(deep)).toBe(repo);
    expect(new GitRoots(dirname(repo)).projectOf(deep)).toBe(repo.split("/").pop());
  });
});
