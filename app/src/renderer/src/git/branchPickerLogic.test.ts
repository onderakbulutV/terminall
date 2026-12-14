import { describe, expect, it } from "vitest";
import { isBranchName, pickerItems } from "./branchPickerLogic";

const list = { current: "main", local: ["main", "feature/login"], remote: ["fix-docs"], base: "main" };
const labels = (query: string) => pickerItems(list, query).map((i) => i.label);

describe("the branch picker", () => {
  it("offers a new branch first, then the local branches and origin's", () => {
    expect(labels("")).toEqual(["Create new branch…", "main", "feature/login", "origin/fix-docs"]);
    expect(pickerItems(list, "").find((i) => i.kind === "local" && i.current)?.label).toBe("main");
  });

  it("finds branches by what is typed, and offers to create a new name", () => {
    expect(labels("login")).toEqual(["Create branch “login”", "feature/login"]);
    expect(labels("feature/login")).toEqual(["feature/login"]);
    expect(labels("docs")).toEqual(["Create branch “docs”", "origin/fix-docs"]);
  });

  it("offers no branch for a name git won't take", () => {
    expect(labels("bad name")).toEqual([]);
    expect(isBranchName("a..b")).toBe(false);
    expect(isBranchName("release/2.0")).toBe(true);
  });
});
