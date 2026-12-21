// npm run eval: every scenario in evals/scenarios and in ~/.terminall/evals/scenarios (your own, never committed).
//   EVAL_REAL=1         real runs with your Claude Code and Codex (uses your plan); otherwise the scenarios' scripts
//   EVAL_K=3            runs of each scenario (pass^k: every run passed); 1 by default
//   EVAL_ONLY=a,b       only these scenarios
//   EVAL_SUPERVISOR=codex   who supervises real runs (claude-code by default)
//   EVAL_KEEP=1         keep the throwaway repositories
//   EVAL_OFF=checks,stall   parts of the harness to turn off, to see what each adds when a model changes:
//                       checks, planner, planfile, stall, escalation, flags, steplimit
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
import { HARNESS_PARTS, passAll, runOnce, type EvalSetup, type RunResult } from "../src/core/agent/evals/harness";
import { loadScenarios } from "../src/core/agent/evals/scenario";
import { ScriptedSupervisor, scriptedRunner } from "../src/core/agent/evals/scripted";
import { agentRunner } from "../src/core/agent/runs/runner";
import { realSystem } from "../src/core/agent/runs/system";

const OWN = join(homedir(), ".terminall", "evals");
const real = process.env.EVAL_REAL === "1";
const k = Math.max(1, Number(process.env.EVAL_K) || 1);
const only = (process.env.EVAL_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const off = new Set((process.env.EVAL_OFF ?? "").split(",").map((x) => x.trim()).filter(Boolean));
const unknown = [...off].filter((p) => !(HARNESS_PARTS as readonly string[]).includes(p));

function realSetup(): EvalSetup {
  const env = cliEnv(process.env);
  const drafts = draftsDir(tmpdir());
  const tools = { run: spawnCli(env), find: (name: string) => findCli(name, env.PATH ?? "", homedir()), draftsDir: drafts };
  const deps = { demo: false, tools, claude: { load: () => loadClaudeSdk(), executable: "", env, draftsDir: drafts } } as unknown as ProviderDeps;
  const provider = process.env.EVAL_SUPERVISOR === "codex" ? "codex" : "claude-code";
  const codex = resolve("node_modules/.bin/codex");
  return {
    workDir: join(OWN, "repos"),                       // outside the temporary folder, as a real project is
    runner: () => agentRunner(realSystem(process.env), { executables: { claude: "", codex, grok: "" } }),
    supervisor: () => supervisorFor({ ...defaultAgent(), provider, step_models: false }, deps),
    checks: shellCheckRunner(process.env, 120_000), seconds: 20 * 60, pause: 1000, keep: process.env.EVAL_KEEP === "1",
  };
}

const scriptedSetup = (): EvalSetup => ({
  workDir: join(tmpdir(), "terminall-evals"),
  runner: (s) => scriptedRunner(s.fake?.runs ?? []),
  supervisor: async (s, project) => new ScriptedSupervisor(s, project),
  checks: shellCheckRunner(process.env, 60_000), seconds: 60, pause: 5, keep: process.env.EVAL_KEEP === "1",
});

it(real ? "runs the scenarios with the real agents" : "runs the scenarios with their scripts", async () => {
  const { scenarios, problems } = loadScenarios([resolve("evals/scenarios"), join(OWN, "scenarios")]);
  for (const p of problems) process.stderr.write(`Skipped ${p}\n`);
  const chosen = scenarios.filter((s) => (!only.length || only.includes(s.id)) && (real ? s.real : s.fake));
  process.stdout.write(`\n${chosen.length} scenario${chosen.length === 1 ? "" : "s"} × ${k} run${k === 1 ? "" : "s"}`
    + `${real ? ", with your real agents" : ", with their scripts"}\n`);
  expect(unknown, `EVAL_OFF knows only ${HARNESS_PARTS.join(", ")}`).toEqual([]);
  const setup = { ...(real ? realSetup() : scriptedSetup()), off };
  mkdirSync(setup.workDir, { recursive: true });
  const all: RunResult[][] = [];
  const lines: string[] = [];
  for (const s of chosen) {
    const runs: RunResult[] = [];
    for (let n = 1; n <= k; n += 1) runs.push(await runOnce(s, setup, n));
    all.push(runs);
    const passed = runs.filter((r) => r.passed).length;
    const labels = [...new Set(runs.flatMap((r) => r.labels))];
    lines.push(`${s.id.padEnd(20)} ${`${passed}/${runs.length}`.padEnd(5)} ${s.expect === "fail" ? "(control) " : ""}`
      + `${labels.join("; ") || "passed"}${runs.some((r) => r.flagged) ? " · flagged a report" : ""}`);
  }
  const summary = `pass^${k}: ${Math.round(passAll(all.filter((_, i) => chosen[i].expect === "pass")) * 100)}% of `
    + `${chosen.filter((s) => s.expect === "pass").length} scenarios · ${real ? "real runs" : "scripts"}`
    + `${off.size ? ` · off: ${[...off].join(", ")}` : ""}`;
  process.stdout.write(`\n${[...lines, summary].join("\n")}\n\n`);            // shown also when the run passes
  mkdirSync(join(OWN, "results"), { recursive: true });
  writeFileSync(join(OWN, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}-${real ? "real" : "scripted"}.json`),
    JSON.stringify({ real, k, off: [...off], runs: all }, null, 2));
  if (!real && !off.size) {                                // with parts off, the outcomes are what is being measured
    for (const [i, s] of chosen.entries()) expect([s.id, all[i].every((r) => r.passed)]).toEqual([s.id, s.expect === "pass"]);
  }
});
