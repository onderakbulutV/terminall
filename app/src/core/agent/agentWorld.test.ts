import { describe, expect, it } from "vitest";
import type { TtyProcess } from "../system/processes";
import type { Dashboard } from "../dashboard";
import { GitRoots } from "../git/root";
import { appTerminals, dashboardWorld, MainRequests, type TerminalOp } from "./agentWorld";

const proc = (name: string, pgid: number, tpgid: number): TtyProcess => ({ pid: pgid, ppid: 1, pgid, tpgid, sec: 5, args: name, name });

describe("the app's terminals, through the main process", () => {
  it("are asked by id and answered in any order", async () => {
    const asked: [number, TerminalOp][] = [];
    const requests = new MainRequests((id, op) => asked.push([id, op]));
    const io = appTerminals(requests.ask, () => new Map([["ttys001", "t1"]]), () => new Map());
    const screen = io.screen("t1");
    const write = io.write("t1", "x");
    expect(asked).toEqual([[1, { kind: "screen", terminal: "t1" }], [2, { kind: "write", terminal: "t1", data: "x" }]]);
    requests.answered(2, false);
    requests.answered(1, "❯ ");
    expect([await screen, await write]).toEqual(["❯ ", false]);
    expect([io.terminalOn("ttys001"), io.terminalOn("ttys009")]).toEqual(["t1", null]);
  });

  it("take text only while the agent is the terminal's foreground program", () => {
    let table = new Map([["ttys001", [proc("zsh", 10, 20), proc("claude", 20, 20)]]]);
    const io = appTerminals(async () => null, () => new Map(), () => table);
    expect([io.agentInFront("ttys001", "claude"), io.agentInFront("ttys001", "codex")]).toEqual([true, false]);
    table = new Map([["ttys001", [proc("zsh", 10, 10), proc("claude", 20, 10)]]]);     // claude suspended: the shell has it
    expect(io.agentInFront("ttys001", "claude")).toBe(false);
  });
});

describe("the dashboard as General Agent Chat sees it", () => {
  it("notes a card's typing and its Enter in the live feed", () => {
    const noted: unknown[][] = [];
    const dashboard = { sessions: [], addFlow: (...args: unknown[]) => noted.push(args) } as unknown as Dashboard;
    const world = dashboardWorld(dashboard, new GitRoots("/home"), () => 0, () => new Map([["ttys001", "t1"]]));
    world.addFlow(10, "s1", "api-refactor", "dash", "[acme-api] add a health check");
    world.addFlow(11, "s1", "api-refactor", "enter", "");
    expect(noted).toEqual([[10, "s1", "api-refactor", "dash", "[acme-api] add a health check"],
      [11, "s1", "api-refactor", "enter", ""]]);
    expect([world.runsHere("ttys001"), world.runsHere("ttys009")]).toEqual([true, false]);
  });
});
