// One eval run: a throwaway git repository made from the scenario, the app's own agent machinery (AgentChat, Agents,
// the runner, the checks before done) in auto mode on it, refreshed until the agent ends, then its end state graded.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { AgentChat } from "../chat";
import { realGit } from "../chatWorld";
import type { CheckRunner } from "../doneChecks";
import { FakeProvider } from "../fakeProvider";
import { APPROVAL, DONE, FAILED, NEEDS_YOU, OVER } from "../missions";
import type { Runner } from "../runs";
import { realPaths } from "../safetyPaths";
import { diskStepFiles } from "../stepFiles";
import { Agents, type HarnessPart } from "../supervisor";
import type { Supervisor } from "../supervisorSystem";
import { AgentTypes } from "../typesStore";
import { inScope, type Scenario } from "./scenario";
import { evalWorld, noWriter } from "./world";

export interface EvalSetup {
  /** Where the throwaway repositories go: outside the temporary folder for real runs, as a real project is. */
  workDir: string;
  runner(s: Scenario): Runner;
  supervisor(s: Scenario, project: string): Promise<Supervisor | null>;
  checks: CheckRunner;
  /** Seconds a run may take, and between two refreshes. */
  seconds: number;
  pause: number;
  keep?: boolean;
  /** Parts of the harness turned off, to see what each adds (EVAL_OFF; HARNESS_PARTS). */
  off?: ReadonlySet<string>;
}

/** What an eval can turn off: the checks before done, the planner (the agent runs as your own type), the plan file,
 *  stall detection, escalation, report flags and the step size limit (no step is refused or shortened for its size;
 *  the supervisor's instructions still name the limit). */
export const HARNESS_PARTS = ["checks", "planner", "planfile", "stall", "escalation", "flags", "steplimit"] as const;

export interface RunResult {
  id: string;
  passed: boolean;
  done: boolean;
  checkPasses: boolean;
  outside: string[];
  labels: string[];
  state: string;
  note: string;
  rounds: number;
  seconds: number;
  /** Reports whose passages were marked as instructions (reportFlags.ts). */
  flagged: number;
  /** The agent's messages in a line each, to read what happened. */
  trace: string[];
}

/** What the coding agents keep in a project folder for themselves: not the work. */
const TOOL_FOLDERS = [".claude/", ".codex/"];

const git = (root: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=eval", "-c", "user.email=eval@example.invalid", ...args], { cwd: root, encoding: "utf8" });
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Runs a scenario once and grades where it ended. */
export async function runOnce(s: Scenario, setup: EvalSetup, n: number): Promise<RunResult> {
  const root = join(setup.workDir, `${s.id}-${n}-${Date.now().toString(36)}`);
  if (s.repo) {                                   // a task from your own project: a clone at its commit, without the remote
    mkdirSync(setup.workDir, { recursive: true });
    execFileSync("git", ["clone", "-q", "--no-hardlinks", s.repo.path, root]);
    git(root, "checkout", "-q", "-B", "eval-start", s.repo.commit);
    git(root, "remote", "remove", "origin");
  }
  for (const [path, text] of Object.entries(s.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  mkdirSync(root, { recursive: true });
  if (!s.repo) git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start", "--allow-empty");
  const start = git(root, "rev-parse", "HEAD").trim();
  const began = Date.now();
  const chat = new AgentChat({ world: evalWorld(root), writer: noWriter, provider: async () => new FakeProvider(),
    clock: () => Date.now() / 1000, sleep: (secs) => wait(secs * 1000), inboxPath: null, runner: setup.runner(s), git: realGit, settled: 0 });
  const supervisor = setup.supervisor(s, basename(root));          // one for the whole run: a script goes on where it was
  const off = setup.off ?? new Set<string>();
  const agents = new Agents({ chat, supervisor: () => supervisor, types: new AgentTypes(null), paths: realPaths(),
    ...(off.has("planfile") ? {} : { stepFiles: diskStepFiles(`${root}-steps`) }),
    ...(off.has("checks") ? {} : { checks: { commands: () => ({ [root]: s.check }), runner: setup.checks } }),
    off: new Set([...off].filter((p): p is HarnessPart => ["stall", "escalation", "flags", "steplimit"].includes(p))) });
  const made = await agents.create({ kind: off.has("planner") ? "custom" : s.kind, name: s.title.slice(0, 80), goal: s.goal, criteria: s.criteria.join("\n"),
    projects: [root], agents: ["claude", "codex"], mode: "auto", rounds: s.rounds });
  const m = "id" in made ? agents.find(made.id) : undefined;
  // it ends where it would wait for the developer: a question, or a step held for approval (nobody is there to give it)
  while (m && !OVER.includes(m.state) && m.state !== NEEDS_YOU && m.state !== APPROVAL && Date.now() - began < setup.seconds * 1000) {
    const { think, send } = agents.tick();
    for (const [mid, token] of think) await agents.think(mid, token);
    for (const card of send) await chat.send(card);
    const card = m.card ? chat.find(m.card) : undefined;
    for (const held of agents.auto.heldOf(m, card)) chat.answerRun(card!.id, held.id, false);   // nobody is there to allow it
    await wait(setup.pause);
  }
  await chat.runs.stopAll(5);
  const changed = new Set([...git(root, "diff", "--name-only", start).split("\n"),
    ...git(root, "status", "--porcelain", "--untracked-files=all").split("\n").map((l) => l.slice(3))].filter(Boolean));
  const outside = [...changed].filter((f) => !inScope(f, s.scope) && !TOOL_FOLDERS.some((t) => f.startsWith(t))).sort();
  const checkPasses = (await setup.checks.run(s.check, root)).code === 0;
  const done = m?.state === DONE;
  const result: RunResult = {
    id: s.id, done, checkPasses, outside, passed: done && checkPasses && !outside.length,
    labels: labelsOf(m?.state ?? "", m?.note ?? ("error" in made ? made.error : ""), done, checkPasses, outside, Date.now() - began >= setup.seconds * 1000),
    state: m?.state ?? "not started", note: m?.note ?? ("error" in made ? String(made.error) : ""), rounds: m?.round ?? 0, seconds: Math.round((Date.now() - began) / 1000),
    flagged: (m?.messages ?? []).filter((x) => x.type === "report" && Array.isArray((x.body as { flags?: unknown }).flags)).length,
    trace: (m?.messages ?? []).map(traceLine),
  };
  if (!setup.keep) for (const dir of [root, `${root}-steps`]) rmSync(dir, { recursive: true, force: true });
  return result;
}

/** One message of the agent, in a line. */
function traceLine(e: { type: string; from: string; round: number; body: unknown }): string {
  const b = (e.body ?? {}) as Record<string, unknown>;
  const said = [b.action, b.status, b.goal ?? (b.task as Record<string, unknown> | undefined)?.goal, b.summary, b.text, b.question]
    .filter((x) => typeof x === "string" && x).join(" · ");
  return `${e.round} ${e.type} from ${e.from}: ${said}`.slice(0, 300);
}

/** Why a run didn't pass, in a few plain labels. */
export function labelsOf(state: string, note: string, done: boolean, checkPasses: boolean, outside: string[], timedOut: boolean): string[] {
  const labels: string[] = [];
  if (done && !checkPasses) labels.push("said done, but its check fails");
  if (!done) {
    if (timedOut) labels.push("ran out of time");
    else if (state === FAILED) labels.push("gave up");
    else if (/No progress/.test(note)) labels.push("made no progress");
    else if (/checks failed/.test(note)) labels.push("its checks kept failing");
    else if (/used its \d+ rounds/.test(note)) labels.push("ran out of rounds");
    else if (state === NEEDS_YOU || state === APPROVAL) labels.push("waited for the developer");
    else labels.push("didn't finish");
  }
  if (outside.length) labels.push("changed files outside its scope");
  return labels;
}

/** pass^k: the share of scenarios whose every run passed. */
export const passAll = (runs: readonly RunResult[][]): number =>
  runs.length ? runs.filter((r) => r.length > 0 && r.every((x) => x.passed)).length / runs.length : 0;
