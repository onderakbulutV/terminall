import { describe, expect, it } from "vitest";
import { kindLabel, suggestDestination } from "./worktree";

describe("the worktree form", () => {
  it("suggests a sibling folder named after the checkout and the branch", () => {
    expect(suggestDestination("/code/app", "fix/login bug")).toBe("/code/app-fix-login-bug");
    expect(suggestDestination("/code/app", "--")).toBe("/code/app-worktree");
    expect(suggestDestination("/app", "x")).toBe("/app-x");
  });

  it("names the session types", () => {
    expect(kindLabel("codex")).toBe("Codex");
    expect(kindLabel("other")).toBe("other");
  });
});
