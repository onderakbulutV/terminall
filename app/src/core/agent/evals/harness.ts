// One eval run: a throwaway git repository made from the scenario, the app's own agent machinery (AgentChat, Agents,
// the runner, the checks before done) in auto mode on it, refreshed until the agent ends, then its end state graded.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { arr, type Json } from "../../json";
import { AgentChat } from "../chat";
import { realGit } from "../chatWorld";
import type { CheckRunner } from "../doneChecks";
import { FakeProvider } from "../fakeProvider";
import { APPROVAL, DONE, FAILED, NEEDS_YOU, OVER } from "../missions";
import { pieceJoins } from "../pieceJoin";
import { currentCards, type PieceState } from "../pieceState";
import { pieceTrees } from "../pieceTrees";
import { PortBlocks } from "../portBlocks";
import type { Runner } from "../runs";
import { realPaths } from "../safetyPaths";
import { diskStepFiles } from "../stepFiles";
import { Agents, type HarnessPart } from "../supervisor";
import type { Supervisor } from "../supervisorSystem";
import { AgentTypes } from "../typesStore";
import { RunTimes, type Worked } from "./runTimes";
import { ProjectNotes } from "../notes/projectNotes";
import { inScope, type Arm, type Scenario } from "./scenario";
import { evalWorld, noWriter } from "./world";

export interface EvalSetup {
  /** Where the throwaway repositories go: outside the temporary folder for real runs, as a real project is. */
  workDir: string;
  runner(s: Scenario): Runner;
  supervisor(s: Scenario, project: string, arm: Arm): Promise<Supervisor | null>;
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

/** What came of the steps its supervisor could send side by side. */
export interface Beside {
  /** Decisions with more than one step that changes files, before terminALL checked them. */
  offered: number;
  /** Rounds whose steps did run side by side. */
  rounds: number;
  /** How each of those steps ended. */
  steps: { round: number; id: string; state: PieceState; note: string }[];
  /** Why steps that were given together went one at a time, or were sent later. */
  held: string[];
}

export interface RunResult {
  id: string;
  arm: Arm;
  passed: boolean;
  done: boolean;
  checkPasses: boolean;
  outside: string[];
  labels: string[];
  state: string;
  note: string;
  rounds: number;
  /** From creating the agent to its end. */
  seconds: number;
  worked: Worked;
  beside: Beside;
  /** The sub-agents its steps went to, in order, each once in a row. */
  way: string[];
  /** The notes Ally suggested when it was done. */
  suggested: string[];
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

/** The same supervisor, with `offered` told of each decision that holds several steps that change files. */
const counted = (supervisor: Supervisor, offered: () => void): Supervisor => Object.create(supervisor, { ask: { value:
  async (system: string, text: string, schema: Json): Promise<Json> => {
    const d = await supervisor.ask(system, text, schema);
    if (arr(d.steps).filter((x) => (x as Json | null)?.read_only !== true).length > 1) offered();
    return d;
  } } }) as Supervisor;

/** Runs a scenario once, its steps one at a time or side by side, and grades where it ended. */
export async function runOnce(s: Scenario, setup: EvalSetup, n: number, arm: Arm = "one"): Promise<RunResult> {
  const root = join(setup.workDir, `${s.id}-${arm}-${n}-${Date.now().toString(36)}`);
  const trees = `${root}-trees`;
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
  const times = new RunTimes();
  const beside: Beside = { offered: 0, rounds: 0, steps: [], held: [] };
  const pieces = new Map<string, Beside["steps"][number]>();
  const chat = new AgentChat({ world: evalWorld(root), writer: noWriter, provider: async () => new FakeProvider(),
    clock: () => Date.now() / 1000, sleep: (secs) => wait(secs * 1000), inboxPath: null, runner: times.watch(setup.runner(s)), git: realGit, settled: 0 });
  // one for the whole run: a script goes on where it was
  const supervisor = setup.supervisor(s, basename(root), arm).then((x) => x && counted(x, () => { beside.offered += 1; }));
  const off = setup.off ?? new Set<string>();
  const notes = new ProjectNotes();
  const agents = new Agents({ chat, supervisor: () => supervisor, notes, types: new AgentTypes(null), paths: realPaths(),
    ...(arm === "side" ? { sideBySide: { trees: pieceTrees(trees, homedir()), joins: pieceJoins(), ports: new PortBlocks(), on: () => true } } : {}),
    ...(off.has("planfile") ? {} : { stepFiles: diskStepFiles(`${root}-steps`) }),
    ...(off.has("checks") ? {} : { checks: { commands: () => ({ [root]: s.check }), runner: setup.checks } }),
    off: new Set([...off].filter((p): p is HarnessPart => ["stall", "escalation", "flags", "steplimit"].includes(p))) });
  if (s.notes) notes.save(root, s.notes, "", true);
  const began = Date.now();
  const made = await agents.create({ kind: off.has("planner") ? "custom" : s.kind, name: s.title.slice(0, 80), goal: s.goal, criteria: s.criteria.join("\n"),
    projects: [root], agents: ["claude", "codex"], mode: "auto", rounds: s.rounds });
  const m = "id" in made ? agents.find(made.id) : undefined;
  // it ends where it would wait for the developer: a question, or a step held for approval (nobody is there to give it)
  while (m && !OVER.includes(m.state) && m.state !== NEEDS_YOU && m.state !== APPROVAL && Date.now() - began < setup.seconds * 1000) {
    const { think, send } = agents.tick();
    for (const [mid, token] of think) await agents.think(mid, token);
    for (const card of send) await chat.send(card);
    for (const card of currentCards(chat, m)) {
      for (const held of agents.auto.heldOf(m, card)) chat.answerRun(card.id, held.id, false);   // nobody is there to allow it
    }
    for (const p of m.pieces) {
      if (chat.find(p.card)?.sentText) pieces.set(`${p.round}:${p.id}`, { round: p.round, id: p.id, state: p.state, note: p.note });
    }
    await wait(setup.pause);
  }
  const ended = Date.now();
  const state = m?.state ?? "not started", note = m?.note ?? ("error" in made ? String(made.error) : "");
  const worked = times.worked();
  if (m && !OVER.includes(m.state)) await agents.stop(m.id);
  await chat.runs.stopAll(5);
  await agents.pieces.settled();
  beside.steps = [...pieces.values()];
  beside.rounds = new Set(beside.steps.filter((p, i, all) => all.some((x, j) => j < i && x.round === p.round)).map((p) => p.round)).size;
  beside.held = (m?.messages ?? []).map((x) => String((x.body as Json).text ?? "")).filter((t) => t.startsWith("Not sent in round"));
  const changed = new Set([...git(root, "diff", "--name-only", start).split("\n"),
    ...git(root, "status", "--porcelain", "--untracked-files=all").split("\n").map((l) => l.slice(3))].filter(Boolean));
  const outside = [...changed].filter((f) => !inScope(f, s.scope) && !TOOL_FOLDERS.some((t) => f.startsWith(t))).sort();
  const checkPasses = (await setup.checks.run(s.check, root)).code === 0;
  const done = state === DONE;
  const way = (m?.messages ?? []).filter((x) => x.type === "brief").map((x) => String((x.body as Json).slot ?? "").replace(/-\d+$/, ""))
    .filter((slot, i, all) => slot && slot !== all[i - 1]);
  const stray = s.way.join() === "researcher" && git(root, "branch", "--format=%(refname:short)").trim().split("\n").length > 1 ? ["left a branch"] : [];
  const astray = s.way.length > 0 && way.join() !== s.way.join() ? [`went ${way.join(", ") || "nowhere"} instead of ${s.way.join(", ")}`] : [];
  const result: RunResult = {
    id: s.id, arm, done, checkPasses, outside, passed: done && checkPasses && !outside.length && !astray.length && !stray.length,
    labels: [...labelsOf(state, note, done, checkPasses, outside, ended - began >= setup.seconds * 1000), ...astray, ...stray], way, suggested: (m?.suggested ?? []).map((x) => `${x.section}: ${x.text}`),
    state, note, rounds: m?.round ?? 0, seconds: Math.round((ended - began) / 100) / 10, worked, beside,
    flagged: (m?.messages ?? []).filter((x) => x.type === "report" && Array.isArray((x.body as { flags?: unknown }).flags)).length,
    trace: (m?.messages ?? []).map(traceLine),
  };
  if (!setup.keep) for (const dir of [root, `${root}-steps`, trees]) rmSync(dir, { recursive: true, force: true });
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
