import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import { sidebarGroups } from "./groups";

const row = (sid: string, terminal: string | null, extra: Partial<SessionRow> = {}) =>
  ({ sid, cwd: "/code/acme-api", live: true, terminal, name: sid, ...extra }) as SessionRow;
const api: Workspace = { id: "api", name: "acme-api", folders: ["/code/acme-api"] };
const docs: Workspace = { id: "docs", name: "docs-site", folders: ["/code/docs-site"] };
const shape = (groups: ReturnType<typeof sidebarGroups>) =>
  groups.map((g) => [g.workspace?.id ?? null, g.items.map((i) => [i.kind, i.key])]);

describe("sidebarGroups", () => {
  it("lists each workspace's terminals first, then the sessions running elsewhere in its folders, the rest in Other", () => {
    const groups = sidebarGroups([api, docs], [row("outside", null), row("s1", "t1"), row("d1", null, { cwd: "/code/docs-site/web" })], [
      { id: "t1", name: "Claude Code · acme-api", workspace: "api" },
      { id: "t2", name: "Codex · docs-site", workspace: "docs" },
    ]);
    expect(shape(groups)).toEqual([
      ["api", [["session", "t:t1"], ["elsewhere", "s:outside"]]],
      ["docs", [["terminal", "t:t2"], ["elsewhere", "s:d1"]]],
    ]);
    const withOther = sidebarGroups([api], [row("far", null, { cwd: "/elsewhere" })], [{ id: "t9", name: "Terminal 9" }]);
    expect(shape(withOther)).toEqual([["api", []], [null, [["terminal", "t:t9"], ["elsewhere", "s:far"]]]]);
  });

  it("lists each folder, then each worktree, with what works in it under it", () => {
    const withKeys: Workspace = { ...api, worktrees: [{ path: "/code/acme-api-keys", branch: "keys", source: "/code/acme-api" }] };
    const [group] = sidebarGroups([withKeys], [row("s1", "t1", { cwd: "/code/acme-api-keys" }), row("far", null, { cwd: "/code/acme-api-keys/src" })], [
      { id: "t1", name: "Claude Code", workspace: "api" },
      { id: "t2", name: "Terminal", workspace: "api", cwd: "/code/acme-api" },
      { id: "t3", name: "Terminal" , workspace: "api" },
    ], [{ id: "c1", agent: "codex", name: "chat", workspace: "api", status: "idle", cwd: "/code/acme-api-keys" }]);
    expect(group.checkouts.map((c) => [c.path, c.worktree?.branch ?? null, c.items.map((i) => i.key)])).toEqual([
      ["/code/acme-api", null, ["t:t2", "t:t3"]],
      ["/code/acme-api-keys", "keys", ["c:c1", "t:t1", "s:far"]],
    ]);
  });

  it("opens a session running elsewhere in its own tab", () => {
    const groups = sidebarGroups([api], [row("s9", null)], []);
    expect(groups[0].items[0]).toMatchObject({ kind: "elsewhere", tabId: "session:s9" });
  });

  it("leaves out closed sessions, and shows a terminal as its session only while the session is open", () => {
    const groups = sidebarGroups([api], [row("s1", "t1", { live: false }), row("old", null, { live: false })],
      [{ id: "t1", name: "Terminal 1", workspace: "api" }]);
    expect(shape(groups)).toEqual([["api", [["terminal", "t:t1"]]]]);
  });

  it("puts a session in the workspace with the deepest folder holding it", () => {
    const web: Workspace = { id: "web", name: "web", folders: ["/code/docs-site/web"] };
    const groups = sidebarGroups([docs, web], [row("d1", null, { cwd: "/code/docs-site/web/src" })], []);
    expect(shape(groups)).toEqual([["docs", []], ["web", [["elsewhere", "s:d1"]]]]);
  });

  it("keeps the terminals opened from no workspace (or a removed one) in Other, shown only when it has something", () => {
    expect(shape(sidebarGroups([api], [], []))).toEqual([["api", []]]);
    const groups = sidebarGroups([api], [], [{ id: "t1", name: "Terminal 1" }, { id: "t2", name: "Terminal 2", workspace: "gone" }]);
    expect(groups.map((g) => [g.workspace?.id ?? null, g.items.length])).toEqual([["api", 0], [null, 2]]);
  });

  it("lists each workspace's chats first, and a chat from none in Other", () => {
    const groups = sidebarGroups([api], [], [{ id: "t1", name: "Terminal 1", workspace: "api" }],
      [{ id: "a", agent: "claude", name: "Claude · acme-api", workspace: "api", status: "working" },
        { id: "b", agent: "codex", name: "Codex · x", status: "idle" }]);
    expect(shape(groups)).toEqual([["api", [["chat", "c:a"], ["terminal", "t:t1"]]], [null, [["chat", "c:b"]]]]);
  });
});
