import { describe, expect, it } from "vitest";
import { sharedProcessTable, type ProcessInfo } from "./processes";

describe("one ps for a refresh", () => {
  it("answers everyone asking within a moment with one ps, and asks again after it or for a new pid", () => {
    const calls: number[][] = [];
    const running = new Map<number, ProcessInfo>([[1, { tty: "ttys001", command: "zsh" }], [2, { tty: "ttys002", command: "claude" }],
      [3, { tty: "ttys003", command: "codex" }]]);
    let now = 0;
    const table = sharedProcessTable((pids) => {
      calls.push([...pids].sort());
      return new Map(pids.filter((p) => running.has(p)).map((p) => [p, running.get(p)!]));
    }, () => now, 500);
    expect([...table([1]).keys()]).toEqual([1]);                // the terminals
    expect([...table([2]).keys()]).toEqual([2]);                // the sessions: a new pid, asked with the first
    expect(calls).toEqual([[1], [1, 2]]);
    now = 1000;                                                 // the next refresh: one ps for both
    expect(table([1]).get(1)?.command).toBe("zsh");
    expect(table([2]).get(2)?.command).toBe("claude");
    expect(calls.at(-1)).toEqual([1, 2]);
    expect(calls).toHaveLength(3);
    running.delete(2);                                          // a pid that ended isn't asked about again
    now = 2000;
    table([1]);
    now = 3000;
    table([1, 3]);
    expect(calls.at(-1)).toEqual([1, 3]);
    expect(table([])).toEqual(new Map());
  });
});
