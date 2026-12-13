import { describe, expect, it } from "vitest";
import type { WorktreePreview } from "@shared/worktree";
import { settle, startForm, withBranch, withDest } from "./worktreeForm";

const PREVIEW: WorktreePreview = { source: "/code/app", repo: "app", base: "a".repeat(40), short: "aaaaaaa", subject: "first",
  branch: "main", detached: false, suggestedBranch: "worktree-1", suggestedDestination: "/code/app-worktree-1" };

describe("the worktree form", () => {
  it("starts from the suggestions, and the folder follows the branch until it is edited", () => {
    let form = startForm(PREVIEW, "claude");
    expect(form).toEqual({ branch: "worktree-1", dest: "/code/app-worktree-1", destEdited: false, kind: "claude" });
    form = withBranch(form, "fix/login ", PREVIEW.source);
    expect(form.dest).toBe("/code/app-fix-login");
    form = withBranch(withDest(form, "/elsewhere/x"), "other", PREVIEW.source);
    expect(form).toMatchObject({ branch: "other", dest: "/elsewhere/x", destEdited: true });
  });

  it("opens the session when the worktree was created", () => {
    const r = settle({ result: { status: "created", message: "", path: "/code/app-x" }, launch: { folder: "/code/app-x", agent: "codex" } });
    expect(r).toEqual({ kind: "created", launch: { folder: "/code/app-x", agent: "codex" },
      message: "Worktree created at /code/app-x. Codex opened there." });
  });

  it("shows a refusal by field, or for the whole form", () => {
    expect(settle({ result: { status: "rejected", message: "Bad branch", path: "", errors: { branch: "Bad branch" } }, launch: null }))
      .toEqual({ kind: "rejected", errors: { branch: "Bad branch" }, message: "Bad branch" });
    expect(settle({ result: { status: "rejected", message: "Open the form again.", path: "" }, launch: null }))
      .toMatchObject({ errors: { form: "Open the form again." } });
    expect(settle({ error: "Choose Terminal, Claude Code or Codex." })).toMatchObject({ kind: "rejected", errors: { form: "Choose Terminal, Claude Code or Codex." } });
  });

  it("says when it isn't sure what was made", () => {
    expect(settle({ result: { status: "uncertain", message: "Git stopped", path: "/x" }, launch: null })).toEqual({ kind: "uncertain", message: "Git stopped" });
  });
});
