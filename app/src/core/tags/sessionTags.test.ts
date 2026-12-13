import { describe, expect, it } from "vitest";
import type { Session } from "../claude/session";
import type { Owner } from "../codex/owners";
import type { Dashboard } from "../dashboard";
import { SessionTags, tagOwner, windowPid } from "./sessionTags";
import { Tags } from "./tags";
import { crc32, tagTone } from "./tone";

const session = (sid: string, agent: "claude" | "codex" = "claude", live = true) =>
  ({ sid, agent, name: sid, cwd: "/tmp/proj", live, tty: live ? "ttys001" : "-" }) as unknown as Session;

function setup(sessions: Session[], owners: [string, Owner][] = [], adoptions: [string, string][] = [], running: (pid: number) => boolean = () => true) {
  const dashboard = {
    sessions,
    ordered: (includeClosed: boolean) => sessions.filter((s) => includeClosed || s.live),
    codexOwners: new Map(owners),
    codexAdoptions: new Map(adoptions),
  } as unknown as Dashboard;
  let n = 0;
  const tags = new Tags(null, { newId: () => `t0000000${n++}` });
  return { tags, sessionTags: new SessionTags(tags, dashboard, () => "proj", running) };
}

describe("tag tones", () => {
  it("match the Python app's zlib.crc32 % 8", () => {
    expect(crc32("t1234abcd")).toBe(659822759);
    expect(crc32("t00000000")).toBe(4000109597);
    expect([tagTone("t1234abcd"), tagTone("tdeadbeef"), tagTone("tabcdef01")]).toEqual([7, 2, 5]);
  });
});

describe("tag owners", () => {
  it("names a Claude session by its id and a Codex row as its scan said", () => {
    const owners = new Map<string, Owner>([["codex:41", { owner: "codex-run:41:20261213", durable: true }]]);
    expect(tagOwner(session("a"), owners)).toEqual({ owner: "claude:a", durable: true });
    expect(tagOwner(session("codex:41", "codex"), owners)?.owner).toBe("codex-run:41:20261213");
    expect(tagOwner(session("codex:42", "codex"), owners)).toBeNull();
  });

  it("reads a Codex window's pid", () => {
    expect(windowPid("codex-run:41:20261213")).toBe(41);
    expect(windowPid("codex-run:41")).toBe(41);
    expect(windowPid("codex:41")).toBeNull();
  });
});

describe("session tags", () => {
  it("creates tags and puts them on sessions", () => {
    const { sessionTags } = setup([session("a"), session("b", "claude", false)]);
    const created = sessionTags.create("release");
    expect(created.error).toBe("");
    const id = created.tags[0].id;
    expect(sessionTags.assign("a", "claude:a", [id])).toEqual({ on: [id], error: "" });
    const roster = sessionTags.roster(false, 0);
    expect(roster.rows.map((r) => r.sid)).toEqual(["a"]);
    expect(roster.rows[0]).toMatchObject({ owner: "claude:a", on: [id], where: "ttys001", project: "proj" });
    expect(roster.tags[0]).toMatchObject({ name: "release", count: 1, tone: tagTone(id) });
    expect(sessionTags.chipsOf()(session("a"))).toEqual([{ id, name: "release", tone: tagTone(id) }]);
    expect(sessionTags.roster(true, 0).rows).toHaveLength(2);
  });

  it("refuses a row whose window was replaced", () => {
    const { sessionTags } = setup([session("codex:41", "codex")], [["codex:41", { owner: "codex-run:41:2", durable: true }]]);
    const id = sessionTags.create("dev").tags[0].id;
    expect(sessionTags.assign("codex:41", "codex-run:41:1", [id]).error).toMatch(/changed while its tags were open/);
    expect(sessionTags.assign("codex:41", "codex-run:41:2", [id]).error).toBe("");
  });

  it("says why a change failed", () => {
    const { sessionTags } = setup([]);
    sessionTags.create("dev");
    expect(sessionTags.create("DEV").error).toMatch(/already a tag/);
    expect(sessionTags.rename("nope", "x").error).toMatch(/no longer exists/);
    const deleted = sessionTags.delete(sessionTags.roster(false, 0).tags[0].id);
    expect(deleted).toMatchObject({ error: "", removed: 0, tags: [] });
  });

  it("moves a window's tags to its thread and drops those of windows that exited", () => {
    const sessions = [session("codex:41", "codex")];
    const { tags, sessionTags } = setup(sessions, [["codex:41", { owner: "codex-run:41:1", durable: true }]],
      [["codex-run:41:1", "codex:thread"]], (pid) => pid !== 7);
    const id = sessionTags.create("dev").tags[0].id;
    tags.assign("codex-run:41:1", [id], true);
    tags.assign("codex-run:7:1", [id], true);
    expect(sessionTags.tick(100)).toBe("");
    expect(tags.of("codex:thread")).toEqual([id]);
    expect(tags.owners()).toEqual(["codex:thread"]);
  });
});
