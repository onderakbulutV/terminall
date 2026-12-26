// npm run eval: every scenario in evals/scenarios and in ~/.terminall/evals/scenarios (your own, never committed).
//   EVAL_REAL=1         real runs with your Claude Code and Codex (uses your plan); otherwise the scenarios' scripts
//   EVAL_K=3            runs of each scenario (pass^k: every run passed); 1 by default
//   EVAL_ONLY=a,b       only these scenarios
//   EVAL_SUPERVISOR=codex   who supervises real runs (claude-code by default)
//   EVAL_KEEP=1         keep the throwaway repositories
//   EVAL_OFF=checks,stall   parts of the harness to turn off, to see what each adds when a model changes:
//                       checks, planner, planfile, stall, escalation, flags, steplimit
//   EVAL_ARM=both       the longer scenarios with parts to compare, each run one step at a time and with steps side by side,
//                       and which way did better; side: only side by side; one (the default): one step at a time
// Results are printed and saved to ~/.terminall/evals/results/. With the scripts, each scenario must end as it
// expects (a control must fail), so the grader itself is tested; real runs only report.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { loadClaudeSdk } from "../src/core/drivers/claude/claudeEngine";
import { defaultAgent } from "../src/core/config/agentSettings";
import { supervisorFor, type ProviderDeps } from "../src/core/agent/agentProviders";
import { cliEnv, draftsDir, findCli, spawnCli } from "../src/core/agent/cli";
import { shellCheckRunner } from "../src/core/agent/doneChecks";
import { HARNESS_PARTS, passAll, runOnce, type EvalSetup } from "../src/core/agent/evals/harness";
import type { Pair } from "../src/core/agent/evals/compare";
import { comparison } from "../src/core/agent/evals/comparison";
import { loadScenarios, type Arm, type Scenario } from "../src/core/agent/evals/scenario";
import { ScriptedSupervisor, scriptedRunner } from "../src/core/agent/evals/scripted";
import { agentRunner } from "../src/core/agent/runs/runner";
import { realSystem } from "../src/core/agent/runs/system";

const OWN = join(homedir(), ".terminall", "evals");
const real = process.env.EVAL_REAL === "1";
const k = Math.max(1, Number(process.env.EVAL_K) || 1);
const only = (process.env.EVAL_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const off = new Set((process.env.EVAL_OFF ?? "").split(",").map((x) => x.trim()).filter(Boolean));
const arm = process.env.EVAL_ARM || "one";
const arms: Arm[] = arm === "both" ? ["one", "side"] : [arm as Arm];
const unknown = [...off].filter((p) => !(HARNESS_PARTS as readonly string[]).includes(p));

function realSetup(): EvalSetup {
  const env = cliEnv(process.env);
  const drafts = draftsDir(tmpdir());
  // the copies terminALL is built and tested with (npm ci puts them there)
  const claude = resolve("node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"), codex = resolve("node_modules/.bin/codex");
  const tools = { run: spawnCli(env), find: (name: string) => findCli(name, env.PATH ?? "", homedir()), draftsDir: drafts };
  const deps = { demo: false, tools, claude: { load: () => loadClaudeSdk(), executable: claude, env, draftsDir: drafts } } as unknown as ProviderDeps;
  const provider = process.env.EVAL_SUPERVISOR === "codex" ? "codex" : "claude-code";
  return {
    workDir: join(OWN, "repos"),                       // outside the temporary folder, as a real project is
    runner: () => agentRunner(realSystem(process.env), { executables: { claude, codex, grok: "" } }),
    supervisor: () => supervisorFor({ ...defaultAgent(), provider, step_models: false }, deps),
    checks: shellCheckRunner(process.env, 120_000), seconds: 20 * 60, pause: 1000, keep: process.env.EVAL_KEEP === "1",
  };
}

const scriptedSetup = (): EvalSetup => ({
  workDir: join(tmpdir(), "terminall-evals"),
  runner: (s) => scriptedRunner(s),
  supervisor: async (s, project, way) => new ScriptedSupervisor(s, project, way),
  checks: shellCheckRunner(process.env, 60_000), seconds: 60, pause: 5, keep: process.env.EVAL_KEEP === "1",
});

it(real ? "runs the scenarios with the real agents" : "runs the scenarios with their scripts", async () => {
  const { scenarios, problems } = loadScenarios([resolve("evals/scenarios"), join(OWN, "scenarios")]);
  for (const p of problems) process.stderr.write(`Skipped ${p}\n`);
  const chosen = scenarios.filter((s) => (!only.length || only.includes(s.id)) && (real ? s.real : s.fake)
    // the ones to compare are long: real runs of them only when they are asked for
    && (arm === "one" ? !real || !s.compare || only.length > 0 : s.compare));
  process.stdout.write(`\n${chosen.length} scenario${chosen.length === 1 ? "" : "s"} × ${k} run${k === 1 ? "" : "s"}${arm === "both" ? " × 2 ways" : ""}`
    + `${real ? ", with your real agents" : ", with their scripts"}\n`);
  expect(["one", "side", "both"], "EVAL_ARM is one, side or both").toContain(arm);
  expect(unknown, `EVAL_OFF knows only ${HARNESS_PARTS.join(", ")}`).toEqual([]);
  const setup = { ...(real ? realSetup() : scriptedSetup()), off };
  mkdirSync(setup.workDir, { recursive: true });
  const pairs: Pair[] = chosen.map((s) => ({ id: s.id, one: [], side: [] }));
  const results = join(OWN, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}-${real ? "real" : "scripted"}.json`);
  mkdirSync(join(OWN, "results"), { recursive: true });
  // a round of every scenario at a time, and the ways take turns going first: a busy hour or a nearly used up plan
  // window falls on both alike
  const runScenario = async (s: Scenario, i: number, n: number): Promise<void> => {
    for (const way of n % 2 ? arms : [...arms].reverse()) pairs[i][way].push(await runOnce(s, setup, n, way));
    // saved after each: a long real run that is stopped keeps what it has
    writeFileSync(results, JSON.stringify({ real, k, arm, off: [...off], runs: pairs.flatMap((p) => arms.map((way) => p[way])).filter((r) => r.length) }, null, 2));
  };
  for (let n = 1; n <= k; n += 1) {
    if (real) for (const [i, s] of chosen.entries()) await runScenario(s, i, n);
    else await Promise.all(chosen.map((s, i) => runScenario(s, i, n)));        // no time is measured with scripts
  }
  const settings = `${real ? "real runs" : "scripts"}${off.size ? ` · off: ${[...off].join(", ")}` : ""}`;
  const lines = arms.length > 1 ? comparison(pairs, real) : pairs.map((p, i) => {
    const runs = p[arms[0]], labels = [...new Set(runs.flatMap((r) => r.labels))];
    return `${p.id.padEnd(20)} ${`${runs.filter((r) => r.passed).length}/${runs.length}`.padEnd(5)} ${chosen[i].expect === "fail" ? "(control) " : ""}`
      + `${labels.join("; ") || "passed"}${runs.some((r) => r.flagged) ? " · flagged a report" : ""}`;
  });
  const summary = arms.map((way) => {
    const told = pairs.filter((_, i) => chosen[i].expect === "pass").map((p) => p[way]);
    return `pass^${k}${arms.length > 1 ? `, ${way === "one" ? "one at a time" : "side by side"}` : ""}: ${Math.round(passAll(told) * 100)}% of ${told.length} scenarios · ${settings}`;
  });
  process.stdout.write(`\n${[...lines, ...summary].join("\n")}\n\n`);         // shown also when the run passes
  if (!real && !off.size) {                                // with parts off, the outcomes are what is being measured
    for (const way of arms) {
      for (const [i, s] of chosen.entries()) expect([s.id, way, pairs[i][way].every((r) => r.passed)]).toEqual([s.id, way, s.expect === "pass"]);
    }
  }
});
