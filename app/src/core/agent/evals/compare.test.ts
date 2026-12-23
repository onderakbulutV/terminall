import { describe, expect, it } from "vitest";
import { finished, Runner } from "../runs";
import { FakeRun } from "../runs/fake";
import { compare, median, share, verdict, whyAlone, type Pair } from "./compare";
import { comparison } from "./comparison";
import type { RunResult } from "./harness";
import { RunTimes } from "./runTimes";

const run = (passed: boolean, seconds: number, beside = 0, busy = seconds): RunResult =>
  ({ passed, seconds, labels: passed ? [] : ["gave up"], worked: { runs: 2, busy, together: 0 }, beside: { offered: 0, rounds: beside, steps: [], held: [] } }) as unknown as RunResult;
const times = (n: number, of: RunResult): RunResult[] => Array.from({ length: n }, () => of);
const pair = (id: string, one: RunResult[], side: RunResult[]): Pair => ({ id, one, side });
const pairs = (one: RunResult, side: RunResult, n = 3): Pair[] => ["a", "b", "c"].map((id) => pair(id, times(n, one), times(n, side)));

describe("comparing one step at a time with steps side by side", () => {
  it("takes a scenario's time only from runs that passed and, for side by side, really ran that way", () => {
    expect([median([]), median([3, 1, 2]), median([4, 1, 2, 3])]).toEqual([null, 2, 2.5]);
    const c = compare(pair("a", [run(true, 100), run(false, 5), run(true, 200)], [run(true, 80, 1, 160), run(true, 20), run(false, 10, 1)]));
    expect(c).toEqual({ id: "a", passed: { one: 2, side: 2 }, beside: 2, seconds: { one: 150, side: 80 }, busy: { one: 150, side: 160 } });
    expect(share([pair("a", [run(true, 100)], [run(true, 50, 1)]), pair("b", [run(true, 100)], [run(true, 200, 1)])], "seconds")).toBeCloseTo(1);
    expect(share([pair("a", [run(true, 100)], [run(true, 50)])], "seconds")).toBeNull();
  });

  it("says why steps went one at a time", () => {
    const alone = (offered: number, held: string[]) => whyAlone({ ...run(true, 1), beside: { offered, rounds: 0, steps: [], held } });
    expect([alone(0, []), alone(1, []), whyAlone(run(true, 1, 1))]).toEqual(["its supervisor sent no steps together", "terminALL refused the steps given together", ""]);
    expect(alone(1, ["Not sent in round 1: b, because the project has uncommitted changes. Send what is left in a later round."])).toBe("the project has uncommitted changes");
  });

  it("says nothing from too few runs, or when steps mostly went one at a time", () => {
    expect(verdict([])).toMatchObject({ verdict: "too little to tell" });
    expect(verdict(pairs(run(true, 100), run(true, 50, 1), 2))).toEqual({ verdict: "too little to tell", why: "fewer than 3 runs of a scenario in each arm" });
    const [a, b] = pairs(run(true, 100), run(true, 50, 1));
    expect(verdict([a, b, pair("c", times(3, run(true, 100)), [run(true, 50, 1), run(true, 90), run(true, 90)])]))
      .toEqual({ verdict: "too little to tell", why: "only 2 of 3 scenarios mostly ran side by side; 3 are needed" });
  });

  it("is worth it only when it is clearly faster and passes as often", () => {
    expect(verdict(pairs(run(true, 100), run(true, 60, 1)))).toEqual({ verdict: "worth it", why: "it takes 60% of the time and passes 9 of 9 runs against 9 of 9" });
    expect(verdict(pairs(run(true, 100), run(true, 90, 1)))).toMatchObject({ verdict: "not worth it" });
    const [a, b, c] = pairs(run(true, 100), run(true, 50, 1));
    expect(verdict([a, b, { ...c, side: [run(true, 50, 1), run(true, 50, 1), run(false, 50, 1)] }]))
      .toEqual({ verdict: "worth it", why: "it takes 50% of the time and passes 8 of 9 runs against 9 of 9" });     // one run is chance
    expect(verdict([a, b, { ...c, side: [run(true, 50, 1), run(false, 50, 1), run(false, 50, 1)] }]))
      .toEqual({ verdict: "not worth it", why: "it passes fewer runs: 7 of 9 against 9 of 9" });
    expect(verdict(pairs(run(false, 100), run(false, 50, 1)))).toEqual({ verdict: "too little to tell", why: "no scenario passed both ways" });
  });

  it("tells times and what they come to only from real runs", () => {
    const real = comparison(pairs(run(true, 100), run(true, 60, 1, 120)), true).join("\n");
    expect(real).toMatch(/^a +3\/3 +3\/3 +3\/3 +1m 40s +1m 00s/m);
    expect(real).toContain("worked 120% of the time they work one step at a time");
    expect(real).toContain("Steps side by side: worth it");
    expect(comparison(pairs(run(true, 100), run(false, 60, 1)), false).join("\n")).not.toMatch(/1m|worth|%/);
  });
});

describe("how long the coding agents worked", () => {
  it("adds up every run, and what of it was at the same time", async () => {
    let now = 0;
    const clock = new RunTimes(() => now);
    const runs: FakeRun[] = [];
    const runner = clock.watch(new Runner(new Map([["claude", (root, sink) => {
      runs.push(new FakeRun(root, sink));
      return runs.at(-1)!;
    }]]), () => true));
    const heard: string[] = [];
    const start = async (at: number): Promise<void> => {
      now = at;
      await runner.create("claude", "/w", (e) => heard.push(e.type)).start("Do it");
    };
    await start(1000);
    await start(3000);
    now = 6000;
    runs[0].emit(finished(true, "Done."));
    now = 7000;
    expect(clock.worked()).toEqual({ runs: 2, busy: 9, together: 3 });          // the second one still works
    runs[1].emit(finished(true, "Done."));
    now = 9000;
    await start(9000);
    now = 9500;
    runs[2].emit(finished(false, "", "Stopped."));
    now = 60_000;
    expect(clock.worked()).toEqual({ runs: 3, busy: 9.5, together: 3 });
    expect(heard).toEqual(["finished", "finished", "finished"]);
  });
});
