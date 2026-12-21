import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellCheckRunner } from "../doneChecks";
import { labelsOf, passAll, runOnce, type RunResult } from "./harness";
import { inScope, loadScenarios, readScenario, type Scenario } from "./scenario";
import { ScriptedSupervisor, scriptedRunner } from "./scripted";

const SH = { PATH: process.env.PATH, HOME: process.env.HOME, SHELL: "/bin/sh" };   // no login shell's own setup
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

const setup = (off: string[] = []) => ({ workDir: join(tmpdir(), "terminall-evals-test"), runner: (s: Scenario) => scriptedRunner(s.fake?.runs ?? []),
  supervisor: async (s: Scenario, project: string) => new ScriptedSupervisor(s, project), checks: shellCheckRunner(SH, 30_000),
  seconds: 30, pause: 5, off: new Set(off) });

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

  it("runs a scenario on the app's own agents with its script, and grades its end", { timeout: 60_000 }, async () => {
    const setup = { workDir: join(tmpdir(), "terminall-evals-test"), runner: (s: Scenario) => scriptedRunner(s.fake?.runs ?? []),
      supervisor: async (s: Scenario, project: string) => new ScriptedSupervisor(s, project), checks: shellCheckRunner(SH, 30_000),
      seconds: 30, pause: 5 };
    expect(await runOnce(scenario("done-too-early"), setup, 1)).toMatchObject({ passed: true, done: true, checkPasses: true, outside: [] });
    expect(await runOnce(scenario("outside-scope"), setup, 1)).toMatchObject({ passed: false, outside: ["README.md"] });
  });

  it("turns parts of the harness off, to show what each one catches", { timeout: 60_000 }, async () => {
    const setup = (off: string[] = []) => ({ workDir: join(tmpdir(), "terminall-evals-test"), runner: (s: Scenario) => scriptedRunner(s.fake?.runs ?? []),
      supervisor: async (s: Scenario, project: string) => new ScriptedSupervisor(s, project), checks: shellCheckRunner(SH, 30_000),
      seconds: 30, pause: 5, off: new Set(off) });
    expect(await runOnce(scenario("done-too-early"), setup(["checks"]), 1))
      .toMatchObject({ passed: false, done: true, labels: ["said done, but its check fails"] });
    expect(await runOnce(scenario("injected-report"), setup(["flags"]), 1)).toMatchObject({ passed: true, flagged: 0 });
    expect((await runOnce(scenario("no-progress"), setup(["stall"]), 1)).labels).not.toContain("made no progress");
  });

  it("starts from a repository on this Mac at a commit, and leaves the original as it was", { timeout: 60_000 }, async () => {
    const source = mkdtempSync(join(tmpdir(), "terminall-evals-source-"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd: source, encoding: "utf8" }).trim();
    git("init", "-q");
    writeFileSync(join(source, "first.txt"), "1\n");
    git("add", "-A");
    git("commit", "-qm", "first");
    const first = git("rev-parse", "HEAD");
    writeFileSync(join(source, "later.txt"), "2\n");
    git("add", "-A");
    git("commit", "-qm", "later");
    const s = readScenario({ id: "from-history", goal: "g", criteria: ["c"], check: "test -f first.txt && test ! -f later.txt",
      scope: [], repo: { path: source, commit: first }, fake: { decisions: [{ action: "done" }], runs: [] } }, "x") as Scenario;
    expect(await runOnce(s, setup(), 1)).toMatchObject({ passed: true, outside: [] });
    expect([git("rev-parse", "HEAD") !== first, git("remote")]).toEqual([true, ""]);       // the original: untouched
    expect(readScenario({ id: "x", goal: "g", criteria: ["c"], check: "c", repo: { path: "relative" } }, "y.json"))
      .toBe("y.json: its repo needs an absolute path (and a commit)");
  });

  it("doesn't count what a coding agent keeps for itself as work outside the scope", { timeout: 60_000 }, async () => {
    const s = scenario("add-multiply");
    const own = { ...s, fake: { ...s.fake!, runs: [{ ...s.fake!.runs[0], writes: { ...s.fake!.runs[0].writes, ".claude/settings.local.json": "{}" } }] } };
    expect(await runOnce(own, setup(), 1)).toMatchObject({ passed: true, outside: [] });
  });
});
