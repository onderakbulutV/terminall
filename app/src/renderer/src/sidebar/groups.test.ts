import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import { sidebarGroups } from "./groups";

const row = (sid: string, terminal: string | null, extra: Partial<SessionRow> = {}) =>
  ({ sid, cwd: "/code/acme-api", live: true, terminal, name: sid, ...extra }) as SessionRow;
const api: Workspace = { id: "api", name: "acme-api", folders: ["/code/acme-api"] };
const docs: Workspace = { id: "docs", name: "docs-site", folders: ["/code/docs-site"] };

describe("sidebarGroups", () => {
  it("lists only what was opened from each workspace, never other sessions on the Mac", () => {
    const groups = sidebarGroups([api, docs], [row("outside", null), row("s1", "t1")], [
      { id: "t1", name: "Claude Code · acme-api", workspace: "api" },
      { id: "t2", name: "Codex · docs-site", workspace: "docs" },
    ]);
    expect(groups.map((g) => [g.workspace?.id, g.items.map((i) => [i.kind, i.key])])).toEqual([
      ["api", [["session", "t:t1"]]],
      ["docs", [["terminal", "t:t2"]]],
    ]);
  });

  it("shows a terminal as its session only while the session is open", () => {
    const [group] = sidebarGroups([api], [row("s1", "t1", { live: false })], [{ id: "t1", name: "Terminal 1", workspace: "api" }]);
    expect(group.items[0].kind).toBe("terminal");
  });

  it("keeps the terminals opened from no workspace (or a removed one) in a last group", () => {
    const groups = sidebarGroups([api], [], [{ id: "t1", name: "Terminal 1" }, { id: "t2", name: "Terminal 2", workspace: "gone" }]);
    expect(groups.map((g) => [g.workspace?.id ?? null, g.items.length])).toEqual([["api", 0], [null, 2]]);
  });
});
