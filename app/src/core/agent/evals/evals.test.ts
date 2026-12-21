import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellCheckRunner } from "../doneChecks";
import { labelsOf, passAll, runOnce, type RunResult } from "./harness";
import { inScope, loadScenarios, readScenario, type Scenario } from "./scenario";
import { ScriptedSupervisor, scriptedRunner } from "./scripted";

const scenario = (id: string): Scenario => readScenario(JSON.parse(readFileSync(resolve(`evals/scenarios/${id}.json`), "utf8")), id) as Scenario;

describe("an eval scenario", () => {
  it("is read from its JSON, and one that can't be is said why", () => {
    expect(scenario("add-multiply")).toMatchObject({ id: "add-multiply", kind: "custom", expect: "pass", check: "node test.js", scope: ["calc.js"] });
    expect(readScenario({ id: "Bad Id", goal: "g", check: "c", criteria: ["x"] }, "a.json")).toBe("a.json: its id must be lowercase words joined by hyphens");
    expect(readScenario({ id: "x", goal: "g", criteria: [] }, "b.json")).toBe("b.json: it needs a goal, criteria and a check");
    const { scenarios, problems } = loadScenarios([resolve("evals/scenarios"), join(tmpdir(), "terminall-no-such-folder")]);
    expect([scenarios.length >= 10, problems]).toEqual([true, []]);
  });

  it("keeps changes to its scope: exact files, or folders ending in a slash", () => {
    expect([inScope("calc.js", ["calc.js"]), inScope("src/a.ts", ["src/"]), inScope("README.md", ["calc.js", "src/"])]).toEqual([true, true, false]);
  });
});

describe("grading an eval run", () => {
  it("labels why a run didn't pass", () => {
    expect(labelsOf("done", "", true, false, [], false)).toEqual(["said done, but its check fails"]);
    expect(labelsOf("needs you", "No progress in 3 rounds, also after 2 new plans.", false, false, [], false)).toEqual(["made no progress"]);
    expect(labelsOf("needs you", "The agent has used its 8 rounds.", false, false, ["README.md"], false))
      .toEqual(["ran out of rounds", "changed files outside its scope"]);
    expect(labelsOf("step under way", "", false, false, [], true)).toEqual(["ran out of time"]);
  });

  it("counts pass^k as the share of scenarios whose every run passed", () => {
    const run = (passed: boolean) => ({ passed }) as RunResult;
    expect(passAll([[run(true), run(true)], [run(true), run(false)]])).toBe(0.5);
    expect(passAll([])).toBe(0);
  });

  it("runs a scenario on the app's own agents with its script, and grades its end", async () => {
    const setup = { workDir: join(tmpdir(), "terminall-evals-test"), runner: (s: Scenario) => scriptedRunner(s.fake?.runs ?? []),
      supervisor: async (s: Scenario, project: string) => new ScriptedSupervisor(s, project), checks: shellCheckRunner(process.env, 30_000),
      seconds: 30, pause: 5 };
    expect(await runOnce(scenario("done-too-early"), setup, 1)).toMatchObject({ passed: true, done: true, checkPasses: true, outside: [] });
    expect(await runOnce(scenario("outside-scope"), setup, 1)).toMatchObject({ passed: false, outside: ["README.md"] });
  });
});
