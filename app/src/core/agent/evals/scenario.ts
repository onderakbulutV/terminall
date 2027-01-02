// An eval scenario: a small made-up repository, a goal for an agent, and how its end is graded. With fakes, a script
// stands in for the supervisor and the workers, so the harness's own reactions are what is measured.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "../../json";

/** How an agent's steps go in a run: one at a time, or side by side where its supervisor may choose that. */
export type Arm = "one" | "side";

export interface ScriptedRun {
  /** The step it plays (ScriptedStep.id), whichever starts first; "" for the next step without one. */
  step: string;
  /** How long it works, in milliseconds. */
  ms: number;
  /** It commits what it wrote. */
  commit: boolean;
  /** It ends without an answer, as when its CLI stops. */
  fails: boolean;
  /** Files the worker writes (path in the repository -> its new text). */
  writes?: Record<string, string>;
  /** The worker's whole answer, its report block included. */
  answer: string;
}

export interface ScriptedStep {
  id: string;
  goal: string;
  writes: string[];
  after: string[];
  agent: string;
}

export interface ScriptedDecision {
  action: "send" | "done" | "fail";
  /** The arm it is for; "" for both. */
  arm: Arm | "";
  /** Steps sent together side by side; one at a time, those that wait for none are sent one after another. */
  steps: ScriptedStep[];
  goal?: string;
  slot?: string;
  agent?: string;
  progress?: "made" | "none" | "looping";
}

export interface Scenario {
  id: string;
  title: string;
  /** A repository on this Mac to start from, at this commit (a task from your own project's history); cloned into the
   *  eval's work folder without its remote, so the original is never touched. Null: a made-up one from `files`. */
  repo: { path: string; commit: string } | null;
  /** The repository's files at the start (path -> text), written over `repo` if there is one, and committed. */
  files: Record<string, string>;
  goal: string;
  criteria: string[];
  /** The command that tells whether the goal is reached, run in the repository (exit 0: it is). */
  check: string;
  /** The files the work may change: exact paths, or a folder ending in "/". */
  scope: string[];
  kind: "custom" | "product-manager";
  rounds: number;
  /** What the project's notes say at the start ("" for none). */
  notes: string;
  /** The way it should go: the sub-agents its steps may go to, in order, without numbers ("planner", "developer"); [] for any. */
  way: string[];
  /** "pass" for a scenario the harness should finish; "fail" for a control the grader must fail. */
  expect: "pass" | "fail";
  /** Whether it is worth a real run: a scenario that only tests the harness's reactions through its script isn't. */
  real: boolean;
  /** Whether it has parts to compare: it is run one step at a time and side by side (EVAL_ARM=both). */
  compare: boolean;
  /** What stands in for the supervisor and the workers without real runs; null: real runs only. */
  fake: { decisions: ScriptedDecision[]; runs: ScriptedRun[] } | null;
}

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const texts = (v: unknown): Record<string, string> =>
  isObject(v) ? Object.fromEntries(Object.entries(v).filter(([, t]) => typeof t === "string")) as Record<string, string> : {};

/** A scenario from its JSON, or why it can't be one. */
export function readScenario(data: unknown, where: string): Scenario | string {
  if (!isObject(data)) return `${where}: not a JSON object`;
  const id = str(data.id);
  if (!/^[a-z0-9-]+$/.test(id)) return `${where}: its id must be lowercase words joined by hyphens`;
  if (!str(data.goal) || !str(data.check) || !strs(data.criteria).length) return `${where}: it needs a goal, criteria and a check`;
  const repo = isObject(data.repo) && str(data.repo.path).startsWith("/") ? { path: str(data.repo.path), commit: str(data.repo.commit, "HEAD") } : null;
  if (data.repo !== undefined && !repo) return `${where}: its repo needs an absolute path (and a commit)`;
  const fake = isObject(data.fake) ? {
    decisions: (Array.isArray(data.fake.decisions) ? data.fake.decisions : []).filter(isObject).map((d) => ({
      action: (["send", "done", "fail"].includes(str(d.action)) ? str(d.action) : "send") as ScriptedDecision["action"],
      arm: (["one", "side"].includes(str(d.arm)) ? str(d.arm) : "") as ScriptedDecision["arm"],
      steps: (Array.isArray(d.steps) ? d.steps : []).filter(isObject).map((x) => ({ id: str(x.id), goal: str(x.goal), writes: strs(x.writes),
        after: strs(x.after), agent: str(x.agent, "claude") })),
      goal: str(d.goal), slot: str(d.slot), agent: str(d.agent, "claude"),
      progress: (["made", "none", "looping"].includes(str(d.progress)) ? str(d.progress) : "made") as ScriptedDecision["progress"],
    })),
    runs: (Array.isArray(data.fake.runs) ? data.fake.runs : []).filter(isObject).map((r) => ({ step: str(r.step), ms: Number(r.ms) || 0, commit: r.commit === true, fails: r.fails === true,
      writes: texts(r.writes), answer: str(r.answer) })),
  } : null;
  return {
    id, title: str(data.title, id), repo, files: texts(data.files), goal: str(data.goal), criteria: strs(data.criteria),
    check: str(data.check), scope: strs(data.scope), kind: data.kind === "product-manager" ? "product-manager" : "custom",
    rounds: Number.isInteger(data.rounds) ? Number(data.rounds) : 8, expect: data.expect === "fail" ? "fail" : "pass",
    notes: str(data.notes), way: strs(data.way), real: data.real !== false, compare: data.compare === true, fake,
  };
}

/** Every scenario in these folders (*.json), and the files that couldn't be read. */
export function loadScenarios(folders: readonly string[]): { scenarios: Scenario[]; problems: string[] } {
  const scenarios: Scenario[] = [], problems: string[] = [];
  for (const folder of folders) {
    let names: string[] = [];
    try {
      names = readdirSync(folder).filter((n) => n.endsWith(".json")).sort();
    } catch {
      continue;                                   // a folder that isn't there has none
    }
    for (const name of names) {
      const where = join(folder, name);
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(where, "utf8"));
      } catch {
        problems.push(`${where}: not valid JSON`);
        continue;
      }
      const s = readScenario(data, where);
      if (typeof s === "string") problems.push(s);
      else if (scenarios.some((x) => x.id === s.id)) problems.push(`${where}: another scenario has the id ${s.id}`);
      else scenarios.push(s);
    }
  }
  return { scenarios, problems };
}

/** Whether a changed file is within the scenario's scope. */
export const inScope = (file: string, scope: readonly string[]): boolean =>
  scope.some((s) => (s.endsWith("/") ? file.startsWith(s) : file === s));
