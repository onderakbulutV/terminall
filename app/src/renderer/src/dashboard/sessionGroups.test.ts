import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import { groupSessions, idleLabel } from "./sessionGroups";

const row = (sid: string, status: SessionRow["status"], attention = status === "input?"): SessionRow =>
  ({ sid, status, attention, live: status !== "closed" }) as SessionRow;
const ids = (rows: SessionRow[]) => rows.map((r) => r.sid);

describe("the overview's sessions", () => {
  const rows = [row("busy", "working"), row("stuck", "working", true), row("asks", "input?"), row("quiet", "idle"), row("rest", "idle"),
    row("gone", "closed")];

  it("start with those waiting for you, then those working", () => {
    const groups = groupSessions(rows, null);
    expect(ids(groups.active)).toEqual(["stuck", "asks", "busy"]);
    expect(ids(groups.idle)).toEqual(["quiet", "rest"]);
    expect(ids(groups.closed)).toEqual(["gone"]);
  });

  it("keep the selected one in view when it is idle", () => {
    const groups = groupSessions(rows, "rest");
    expect(ids(groups.active)).toEqual(["stuck", "asks", "busy", "rest"]);
    expect(ids(groups.idle)).toEqual(["quiet"]);
    expect(ids(groupSessions(rows, "busy").active)).toEqual(["stuck", "asks", "busy"]);
  });

  it("are counted in words", () => {
    expect([idleLabel(1), idleLabel(3)]).toEqual(["1 idle session", "3 idle sessions"]);
  });
});
