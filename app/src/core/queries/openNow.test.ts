import { describe, expect, it } from "vitest";
import type { Session } from "../claude/session";
import { openNow, row } from "./openNow";

const s = (sid: string, live: boolean, tty: string) => ({ sid, name: `n-${sid}`, agent: "claude", cwd: `/w/${sid}`, live, tty }) as unknown as Session;
const ctx = {
  sessions: [s("a", true, "ttys001"), s("b", false, "ttys002"), s("c", true, "ttys009")],
  terminalOnTty: new Map([["ttys001", "t1"], ["ttys002", "t2"]]),
  shells: [{ id: "t1", pid: 11 }, { id: "t2", pid: 12 }, { id: "t3", pid: 13 }],
  workingDirs: (pids: number[]) => new Map(pids.map((p) => [p, `/cwd/${p}`])),
};

describe("what is open", () => {
  it("finds a session's folder and terminal, open or closed", () => {
    expect(row("a", ctx)).toEqual({ sid: "a", name: "n-a", agent: "claude", cwd: "/w/a", live: true, terminal: "t1" });
    expect(row("b", ctx)).toMatchObject({ live: false, terminal: null });
    expect(row("zz", ctx)).toBeNull();
  });

  it("lists the live sessions and the app's terminals that run none", () => {
    const now = openNow(ctx);
    expect(now.sessions.map((x) => [x.sid, x.terminal])).toEqual([["a", "t1"], ["c", null]]);
    expect(now.terminals).toEqual([{ id: "t2", cwd: "/cwd/12" }, { id: "t3", cwd: "/cwd/13" }]);
  });
});
