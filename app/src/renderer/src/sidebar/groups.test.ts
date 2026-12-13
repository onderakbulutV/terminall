import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import { sidebarGroups } from "./groups";

const row = (sid: string, cwd: string, extra: Partial<SessionRow> = {}) => ({ sid, cwd, live: true, terminal: null, name: sid, ...extra }) as SessionRow;
const api: Workspace = { id: "api", name: "API", folders: ["/code/acme-api"] };
const docs: Workspace = { id: "docs", name: "Docs", folders: ["/code/docs-site"] };

describe("sidebarGroups", () => {
  it("lists open sessions under the workspace holding their folder, and the rest under Other", () => {
    const groups = sidebarGroups([api, docs], [
      row("s1", "/code/acme-api/src"), row("s2", "/tmp/elsewhere"), row("s3", "/code/acme-api", { live: false }),
    ], []);
    expect(groups.map((g) => [g.workspace?.id ?? "other", g.items.map((i) => i.key)])).toEqual([
      ["api", ["s:s1"]], ["docs", []], ["other", ["s:s2"]],
    ]);
  });

  it("shows a plain terminal by its folder, and a terminal running a session only as the session", () => {
    const groups = sidebarGroups([api], [row("s1", "/code/acme-api", { terminal: "t1" })], [
      { id: "t1", name: "Terminal 1", cwd: "/code/acme-api" }, { id: "t2", name: "Terminal 2", cwd: "/code/acme-api/web" },
    ]);
    expect(groups[0].items.map((i) => i.key)).toEqual(["s:s1", "t:t2"]);
    expect(groups).toHaveLength(1);                          // nothing outside: no Other
  });
});
