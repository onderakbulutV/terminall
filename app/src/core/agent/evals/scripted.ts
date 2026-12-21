// The stand-ins an eval uses without real runs: a supervisor that answers from the scenario's script, and workers
// that write the script's files into the throwaway repository and answer with its report.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Json } from "../../json";
import { finished, Runner, started, type BackgroundRun, type EventSink } from "../runs";
import type { Supervisor } from "../supervisorSystem";
import type { Scenario, ScriptedRun } from "./scenario";

/** Answers each decision the agent asks for with the scenario's next scripted one; "fail" once they run out. */
export class ScriptedSupervisor implements Supervisor {
  readonly label = "Scripted supervisor";
  readonly language = "English";
  readonly instructions = "";
  private next = 0;

  constructor(private readonly scenario: Scenario, private readonly project: string) {}

  async ask(_system: string, _text: string, _schema: Json): Promise<Json> {
    const d = this.scenario.fake?.decisions[this.next++];
    const blank = { project: "", agent: "any", slot: "", goal: "", changes: [], constraints: [], acceptance: [], model: "", model_reason: "" };
    const base = { assessment: "", criteria: [] as Json[], task: blank, question: "", summary: "", branch: "", progress: d?.progress ?? "made" };
    if (!d || d.action === "fail") return { ...base, action: "fail", summary: d ? "The script gives up." : "The script has no more decisions." };
    if (d.action === "done") {
      return { ...base, action: "done", summary: "The goal is reached.",
        criteria: this.scenario.criteria.map((c) => ({ criterion: c, met: true, evidence: "the last report" })) };
    }
    return { ...base, action: "send", task: { ...blank, project: this.project, agent: d.agent || "claude", slot: d.slot ?? "",
      goal: d.goal || this.scenario.goal, changes: ["Do what the goal says"], acceptance: [...this.scenario.criteria] } };
  }
}

/** Workers that play the scenario's runs in order: each writes its files, then finishes with its answer. */
export function scriptedRunner(runs: readonly ScriptedRun[]): Runner {
  let next = 0;
  const make = (agent: string) => (root: string, sink: EventSink): BackgroundRun => new PlayedRun(root, sink, agent, () => runs[next++]);
  return new Runner(new Map([["claude", make("claude")], ["codex", make("codex")]]), () => true);
}

class PlayedRun implements BackgroundRun {
  model = "";
  effort = "";
  resume = "";
  private over = false;

  constructor(readonly root: string, private readonly sink: EventSink, readonly agent: string,
    private readonly take: () => ScriptedRun | undefined) {}

  async start(_prompt: string): Promise<void> {
    const run = this.take();
    this.sink(started(this.resume || `scripted-${Math.random().toString(36).slice(2, 8)}`));
    for (const [path, text] of Object.entries(run?.writes ?? {})) {
      const full = join(this.root, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    setTimeout(() => this.end(Boolean(run), run?.answer ?? "", run ? "" : "The script has no more runs."), 0);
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
