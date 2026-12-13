import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../claude/session";
import { HOME } from "../testing/fixtures";
import { makeSource } from "../worktrees/testSource";
import { worktreeCreate, worktreeStart } from "./worktree";

const deps = { home: HOME };
let source: string;
let sessions: Session[];

beforeEach(() => {
  source = makeSource();
  sessions = [{ sid: "s-1", name: "api", agent: "codex", cwd: source } as unknown as Session,
    { sid: "s-2", name: "nowhere", agent: "claude", cwd: "" } as unknown as Session];
});

describe("the worktree queries", () => {
  it("start the form from the selected session's checkout", async () => {
    const start = await worktreeStart("s-1", sessions, deps);
    expect(start).toMatchObject({ ok: true, name: "api", kind: "codex", preview: { suggestedBranch: "worktree-1", branch: "main" } });
    expect(await worktreeStart("s-2", sessions, deps)).toEqual({ ok: false, error: "nowhere has no folder to start a worktree from." });
    expect(await worktreeStart("zz", sessions, deps)).toMatchObject({ ok: false, error: expect.stringContaining("Select a session first") });
  });

  it("create the worktree from the row's folder, looked up again, and say where to open the session", async () => {
    const start = await worktreeStart("s-1", sessions, deps);
    if (!start.ok) throw new Error(start.error);
    const destination = join(dirname(source), "wt");
    const args = { sid: "s-1", source: start.preview.source, base: start.preview.base, branch: "feature/a", destination, kind: "terminal" };
    const out = await worktreeCreate(args, sessions, deps);
    expect(out).toMatchObject({ result: { status: "created", path: destination }, launch: { folder: destination, agent: "terminal" } });
    expect(existsSync(join(destination, "app.py"))).toBe(true);
    const again = await worktreeCreate({ ...args, sid: "s-1" }, sessions, deps);
    expect(again).toMatchObject({ result: { status: "rejected", errors: { branch: expect.any(String) } }, launch: null });
    expect(await worktreeCreate({ ...args, sid: "gone", branch: "b2", destination: destination + "2" }, sessions, deps))
      .toMatchObject({ result: { status: "rejected", message: expect.stringContaining("no longer listed") } });
  });
});
