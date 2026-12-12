import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanRepo } from "../git/testRepo";
import { HOME } from "../testing/fixtures";
import { createForSession, type WorktreeRequest } from "./forSession";
import { preview } from "./preview";
import { makeSource } from "./testSource";

const deps = { home: HOME };
let request: WorktreeRequest;

beforeEach(async () => {
  const source = makeSource();
  const p = await preview(source, deps);
  if (!p.ok) throw new Error(p.error);
  request = { folder: source, source: p.source, base: p.base, branch: "feature/a", destination: join(dirname(source), "wt"), kind: "claude" };
});

describe("createForSession", () => {
  it("creates the worktree and says to open the chosen session in the folder Git reported", async () => {
    const out = await createForSession(request, deps);
    if ("error" in out) throw new Error(out.error);
    expect(out.result.status).toBe("created");
    expect(out.launch).toEqual({ folder: request.destination, agent: "claude" });
  });

  it("refuses an unknown session type", async () => {
    expect(await createForSession({ ...request, kind: "vim" }, deps)).toEqual({ error: "Choose Terminal, Claude Code or Codex." });
  });

  it("rejects a request whose row is gone or now in another checkout, without creating anything", async () => {
    const gone = await createForSession({ ...request, folder: "" }, deps);
    expect(gone).toMatchObject({ launch: null, result: { status: "rejected", retry: true } });
    const moved = await createForSession({ ...request, folder: cleanRepo() }, deps);
    expect("result" in moved && moved.result.message).toContain("no longer in the checkout");
  });

  it("opens nothing when the worktree wasn't created", async () => {
    const out = await createForSession({ ...request, branch: "bad name" }, deps);
    expect(out).toMatchObject({ launch: null, result: { status: "rejected" } });
  });
});
