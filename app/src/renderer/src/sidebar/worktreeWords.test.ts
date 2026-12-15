import { describe, expect, it } from "vitest";
import { removeWarning } from "./worktreeWords";

const check = { ok: true as const, branch: "keys", changes: 0, unpushed: 0, merged: false, own: 2 };

describe("removeWarning", () => {
  it("says the branch is kept when it isn't merged, with the commits only it has", () => {
    expect(removeWarning({ ...check, unpushed: 2 }, 0, [])).toBe("Its branch keys will be kept, with 2 commits that main and the remotes don't have.");
  });

  it("says what is lost, what is deleted and what closes", () => {
    expect(removeWarning({ ...check, changes: 1, merged: true }, 2, ["api-refactor"])).toBe(
      "1 uncommitted change will be lost. Its branch keys is merged into main, so it will be deleted too. 2 tabs working in it will close. "
      + "Still working in it outside terminALL: api-refactor.");
  });

  it("says a branch with no commits of its own is deleted, not that it was merged", () => {
    expect(removeWarning({ ...check, merged: true, own: 0 }, 1, [])).toBe(
      "Its branch keys has no commits of its own, so it will be deleted too. 1 tab working in it will close.");
  });
});
