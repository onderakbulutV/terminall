import { describe, expect, it } from "vitest";
import type { ProcessInfo } from "./system/processes";
import { terminalsByTty } from "./terminalLinks";

describe("terminalsByTty", () => {
  it("maps each running shell's tty to its terminal, and leaves out the gone and the ttyless", () => {
    const ps = new Map<number, ProcessInfo>([
      [10, { tty: "ttys004", command: "-zsh" }],
      [11, { tty: "??", command: "zsh" }],
    ]);
    const asked: number[][] = [];
    const table = (pids: number[]) => {
      asked.push(pids);
      return new Map(pids.filter((p) => ps.has(p)).map((p) => [p, ps.get(p)!]));
    };
    const shells = [{ id: "a", pid: 10 }, { id: "b", pid: 11 }, { id: "c", pid: 12 }];
    expect([...terminalsByTty(shells, table)]).toEqual([["ttys004", "a"]]);
    expect(asked).toEqual([[10, 11, 12]]);                  // one ps call for all of them
  });
});
