import { describe, expect, it } from "vitest";
import { AGENT_IDS } from "@shared/agents";
import { Dashboard } from "./dashboard";
import { WindowSessions } from "./sessionReader";
import { DEFAULT_SETTINGS } from "./settings";
import type { TtyProcess } from "./system/processes";

const run = (pid: number, name: string): TtyProcess => ({ pid, ppid: 1, pgid: pid, tpgid: pid, sec: 60, args: name, name });

describe("an agent without a reader of its own", () => {
  it("still shows each window it runs in, asking for its folder once", () => {
    const asked: number[][] = [];
    const table = new Map([["ttys001", [run(10, "zsh"), run(12, "grok"), run(15, "grok")]], ["ttys002", [run(20, "vim")]]]);
    const reader = new WindowSessions("grok", () => table, (pids) => { asked.push(pids); return new Map(pids.map((p) => [p, "/work/site"])); }, DEFAULT_SETTINGS);
    const first = reader.scan(1000);
    expect(first.sessions.map((s) => [s.sid, s.name, s.live, s.pid, s.cwd, s.started, s.resumeId])).toEqual([["grok:12", "site", true, 12, "/work/site", 940, ""]]);
    reader.rescan();
    reader.scan(1001);
    expect([asked, first.owners.get("grok:12")]).toEqual([[[12]], { owner: "grok-run:12", durable: false }]);
    const asks = new WindowSessions("grok", () => table, () => new Map(), DEFAULT_SETTINGS, () => ({ state: "blocked", kind: "permission", app: "grok", message: "" }));
    expect(asks.scan(1000).sessions[0].activity(1000).status).toBe("input?");
    const claude = { scan: () => ({ sessions: [], records: [], malformed: [] }), rescan: () => undefined };
    const dashboard = new Dashboard(claude as never, DEFAULT_SETTINGS, null, [reader]);
    dashboard.refresh(1002);
    expect([dashboard.sessions.map((s) => s.sid), dashboard.owners.size, AGENT_IDS.includes("grok")]).toEqual([["grok:12"], 1, true]);
  });
});
