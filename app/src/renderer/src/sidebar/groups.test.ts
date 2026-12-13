import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import { sidebarGroups } from "./groups";

const row = (sid: string, terminal: string | null, extra: Partial<SessionRow> = {}) =>
  ({ sid, cwd: "/code/acme-api", live: true, terminal, name: sid, ...extra }) as SessionRow;
const api: Workspace = { id: "api", name: "acme-api", folders: ["/code/acme-api"] };
const docs: Workspace = { id: "docs", name: "docs-site", folders: ["/code/docs-site"] };
const shape = (groups: ReturnType<typeof sidebarGroups>["groups"]) =>
  groups.map((g) => [g.workspace?.id ?? null, g.items.map((i) => [i.kind, i.key])]);

describe("sidebarGroups", () => {
  it("lists each workspace's terminals first, then the sessions running elsewhere in its folders", () => {
    const { groups } = sidebarGroups([api, docs], [row("outside", null), row("s1", "t1"), row("d1", null, { cwd: "/code/docs-site/web" })], [
      { id: "t1", name: "Claude Code · acme-api", workspace: "api" },
      { id: "t2", name: "Codex · docs-site", workspace: "docs" },
    ]);
    expect(shape(groups)).toEqual([
      ["api", [["session", "t:t1"], ["elsewhere", "s:outside"]]],
      ["docs", [["terminal", "t:t2"], ["elsewhere", "s:d1"]]],
    ]);
  });

  it("opens a session running elsewhere in its own tab", () => {
    const { groups } = sidebarGroups([api], [row("s9", null)], []);
    expect(groups[0].items[0]).toMatchObject({ kind: "elsewhere", tabId: "session:s9" });
  });

  it("leaves out closed sessions, and shows a terminal as its session only while the session is open", () => {
    const { groups } = sidebarGroups([api], [row("s1", "t1", { live: false }), row("old", null, { live: false })],
      [{ id: "t1", name: "Terminal 1", workspace: "api" }]);
    expect(shape(groups)).toEqual([["api", [["terminal", "t:t1"]]]]);
  });

  it("puts a session in the workspace with the deepest folder holding it", () => {
    const web: Workspace = { id: "web", name: "web", folders: ["/code/docs-site/web"] };
    const { groups } = sidebarGroups([docs, web], [row("d1", null, { cwd: "/code/docs-site/web/src" })], []);
    expect(shape(groups)).toEqual([["docs", []], ["web", [["elsewhere", "s:d1"]]]]);
  });

  it("gathers the open sessions no workspace holds by folder, to add as workspaces", () => {
    const { loose } = sidebarGroups([api], [row("a", null, { cwd: "/code/b" }), row("b", null, { cwd: "/code/a" }), row("c", null, { cwd: "/code/b" })], []);
    expect(loose.map((l) => [l.folder, l.rows.map((r) => r.sid)])).toEqual([["/code/a", ["b"]], ["/code/b", ["a", "c"]]]);
  });

  it("keeps the terminals opened from no workspace (or a removed one) in a last group", () => {
    const { groups } = sidebarGroups([api], [], [{ id: "t1", name: "Terminal 1" }, { id: "t2", name: "Terminal 2", workspace: "gone" }]);
    expect(groups.map((g) => [g.workspace?.id ?? null, g.items.length])).toEqual([["api", 0], [null, 2]]);
  });
});
