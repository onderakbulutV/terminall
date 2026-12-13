import { describe, expect, it } from "vitest";
import { folderName, isInside, workspaceOf, type Workspace } from "./workspaces";

const ws = (id: string, ...folders: string[]): Workspace => ({ id, name: id, folders });

describe("workspaces", () => {
  it("knows a folder and what is below it, and nothing that only starts alike", () => {
    expect(isInside("/code/api", "/code/api")).toBe(true);
    expect(isInside("/code/api/src", "/code/api/")).toBe(true);
    expect(isInside("/code/api-v2", "/code/api")).toBe(false);
  });

  it("puts a path in the workspace with the deepest folder holding it", () => {
    const all = [ws("code", "/code"), ws("api", "/code/api"), ws("docs", "/docs")];
    expect(workspaceOf("/code/api/src", all)?.id).toBe("api");
    expect(workspaceOf("/code/web", all)?.id).toBe("code");
    expect(workspaceOf("/tmp/x", all)).toBeNull();
    expect(workspaceOf("", all)).toBeNull();
  });

  it("names a workspace after its folder", () => {
    expect(folderName("/Users/me/code/acme-api/")).toBe("acme-api");
  });
});
