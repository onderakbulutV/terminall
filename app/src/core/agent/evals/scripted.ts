// The stand-ins an eval uses without real runs: a supervisor that answers from the scenario's script, and workers
// that write the script's files into the throwaway repository and answer with its report.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Json } from "../../json";
import { finished, Runner, started, type BackgroundRun, type EventSink } from "../runs";
import type { Supervisor } from "../supervisorSystem";
import type { Arm, Scenario, ScriptedDecision, ScriptedRun } from "./scenario";

/** The script for one arm: one step at a time, steps meant to go together are sent one after another instead. */
export function scriptFor(s: Scenario, arm: Arm): ScriptedDecision[] {
  const own = (s.fake?.decisions ?? []).filter((d) => !d.arm || d.arm === arm);
  if (arm === "side") return own;
  return own.flatMap((d) => (d.steps.length
    ? d.steps.filter((x) => !x.after.length).map((x) => ({ ...d, goal: x.goal, agent: x.agent, steps: [] })) : [d]));
}

/** Answers each decision the agent asks for with the scenario's next scripted one; "fail" once they run out. */
export class ScriptedSupervisor implements Supervisor {
  readonly label = "Scripted supervisor";
  readonly language = "English";
  readonly instructions = "";
  private next = 0;
  private readonly script: ScriptedDecision[];

  constructor(private readonly scenario: Scenario, private readonly project: string, arm: Arm = "one") {
    this.script = scriptFor(scenario, arm);
  }

  async ask(_system: string, _text: string, _schema: Json): Promise<Json> {
    const d = this.script[this.next++];
    const blank = { project: "", agent: "any", slot: "", goal: "", changes: [], constraints: [], acceptance: [], model: "", model_reason: "" };
    const base = { assessment: "", criteria: [] as Json[], task: blank, question: "", summary: "", branch: "", name: "", progress: d?.progress ?? "made" };
    if (!d || d.action === "fail") return { ...base, action: "fail", summary: d ? "The script gives up." : "The script has no more decisions." };
    if (d.action === "done") {
      return { ...base, action: "done", summary: "The goal is reached.",
        criteria: this.scenario.criteria.map((c) => ({ criterion: c, met: true, evidence: "the last report" })) };
    }
    if (d.steps.length) {
      return { ...base, action: "send", steps: d.steps.map((x) => ({ ...blank, project: this.project, agent: x.agent, goal: x.goal,
        changes: ["Do what the goal says"], acceptance: [...this.scenario.criteria], id: x.id, writes: x.writes, after: x.after, read_only: false })) };
    }
    return { ...base, action: "send", task: { ...blank, project: this.project, agent: d.agent || "claude", slot: d.slot ?? "",
      goal: d.goal || this.scenario.goal, changes: ["Do what the goal says"], acceptance: [...this.scenario.criteria] } };
  }
}

/** Workers that play the scenario's runs: a step's own when its goal is in the prompt, else the next one of no step.
 *  Each writes its files, then finishes with its answer. */
export function scriptedRunner(s: Scenario): Runner {
  const left = [...(s.fake?.runs ?? [])];
  const goals = new Map((s.fake?.decisions ?? []).flatMap((d) => d.steps.map((x) => [x.id, x.goal] as const)));
  const take = (prompt: string): ScriptedRun | undefined => {
    const own = left.findIndex((r) => r.step && prompt.includes(goals.get(r.step) ?? "\0"));
    const at = own >= 0 ? own : left.findIndex((r) => !r.step);
    return at >= 0 ? left.splice(at, 1)[0] : undefined;
  };
  const make = (agent: string) => (root: string, sink: EventSink): BackgroundRun => new PlayedRun(root, sink, agent, take);
  return new Runner(new Map([["claude", make("claude")], ["codex", make("codex")]]), () => true);
}

class PlayedRun implements BackgroundRun {
  model = "";
  effort = "";
  resume = "";
  private over = false;

  constructor(readonly root: string, private readonly sink: EventSink, readonly agent: string,
    private readonly take: (prompt: string) => ScriptedRun | undefined) {}

  async start(prompt: string): Promise<void> {
    const run = this.take(prompt);
    this.sink(started(this.resume || `scripted-${Math.random().toString(36).slice(2, 8)}`));
    for (const [path, text] of Object.entries(run?.writes ?? {})) {
      const full = join(this.root, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    if (run?.commit) {
      execFileSync("git", ["add", "-A"], { cwd: this.root });
      execFileSync("git", ["-c", "user.name=eval", "-c", "user.email=eval@example.invalid", "commit", "-qm", "Step"], { cwd: this.root });
    }
    const why = !run ? "The script has no more runs." : run.fails ? "Its CLI stopped." : "";
    setTimeout(() => this.end(!why, run?.answer ?? "", why), run?.ms ?? 0);
  }

  private end(ok: boolean, answer: string, error: string): void {
    if (this.over) return;
    this.over = true;
    this.sink(finished(ok, answer, error));
  }

  answer(): boolean {
    return false;
  }

  steer(): Promise<boolean> {
    return Promise.resolve(false);
  }

  async stop(): Promise<void> {
    this.end(false, "", "Stopped.");
  }

  leftover(): number[] {
    return [];
  }

  unverified(): boolean {
    return false;
  }
}
