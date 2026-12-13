import { describe, expect, it } from "vitest";
import { makeSession } from "../timeline/testing";
import { closeSession, demoCloser, type SessionCloser } from "./closeSession";

function closer(commands: Record<number, string>) {
  const ended: number[] = [];
  const stopped: string[] = [];
  const c: SessionCloser = {
    processes: (pids) => new Map(pids.filter((p) => commands[p]).map((p) => [p, { tty: "ttys004", command: commands[p] }])),
    end: (pid) => void ended.push(pid),
    stopBackground: async (id) => void stopped.push(id),
  };
  return { c, ended, stopped };
}

describe("closing a session from the window", () => {
  it("asks an open session's process to end, and stops a background job through Claude Code", async () => {
    const sessions = [makeSession({ sid: "s-1", name: "api", pid: 85388 }),
      makeSession({ sid: "e1c28e17-4ef6", name: "api", pid: 80932, background: true, jobId: "e1c28e17" })];
    const { c, ended, stopped } = closer({ 85388: "claude", 80932: "claude" });
    expect(await closeSession("s-1", sessions, c)).toEqual({ closed: true, error: "" });
    expect(await closeSession("e1c28e17-4ef6", sessions, c)).toEqual({ closed: true, error: "" });
    expect([ended, stopped]).toEqual([[85388], ["e1c28e17"]]);
  });

  it("never signals a pid another program took, a closed session, or anything in the demo", async () => {
    const sessions = [makeSession({ sid: "s-1", name: "api", pid: 85388 }), makeSession({ sid: "s-2", name: "old", pid: 1, live: false })];
    const { c, ended } = closer({ 85388: "vim" });
    expect(await closeSession("s-1", sessions, c)).toEqual({ closed: false, error: "That session's process has already ended." });
    expect(await closeSession("s-2", sessions, c)).toEqual({ closed: false, error: "That session isn't open any more." });
    expect(await closeSession("nope", sessions, c)).toMatchObject({ closed: false });
    expect(ended).toEqual([]);
    expect((await closeSession("s-1", sessions, demoCloser)).closed).toBe(false);
  });

  it("says why when the agent wouldn't stop", async () => {
    const sessions = [makeSession({ sid: "s-1", name: "api", pid: 85388 })];
    const c: SessionCloser = { ...closer({ 85388: "claude" }).c, end: () => { throw new Error("not permitted"); } };
    expect(await closeSession("s-1", sessions, c)).toEqual({ closed: false, error: "The session couldn't be closed: not permitted" });
  });
});
