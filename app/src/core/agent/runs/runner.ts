// Background runs: a coding agent working on one card without a window. A Runner picks the adapter by agent name,
// so adding an agent is adding an adapter here.
import { ClaudeRun } from "./claude";
import { CodexRun } from "./codex";
import { RunError } from "./errors";
import type { BackgroundRun, EventSink } from "./events";
import { DemoRun, type DemoOptions } from "./fake";
import { TIMING, type RunSystem, type Timing } from "./processRun";

/** Makes a run of one agent in a folder. */
export type RunFactory = (root: string, onEvent: EventSink) => BackgroundRun;

/** The command each agent runs as. */
export const BINARIES: Readonly<Record<string, string>> = { claude: "claude", codex: "codex" };

export const CHECK_EVERY = 60;         // seconds an answer of available() is reused (it is asked on every refresh)

const monotonic = (): number => performance.now() / 1000;

/** Creates runs. available(): the agents that can run here (their command is installed). */
export class Runner {
  private cached: { at: number; agents: readonly string[] } | null = null;

  constructor(
    private readonly adapters: ReadonlyMap<string, RunFactory>,
    private readonly installed: (agent: string) => boolean,
    private readonly clock: () => number = monotonic,
  ) {}

  available(): readonly string[] {
    const now = this.clock();
    if (!this.cached || now - this.cached.at > CHECK_EVERY) {
      this.cached = { at: now, agents: [...this.adapters.keys()].filter((a) => this.installed(a)) };
    }
    return this.cached.agents;
  }

  /** A new run of `agent` in `root`, not started yet, with `model` and `effort` for this run only ("" its own
   *  default). Throws a
   *  RunError for an agent that can't run here. */
  create(agent: string, root: string, onEvent: EventSink, model = "", effort = ""): BackgroundRun {
    const make = this.adapters.get(agent);
    if (!make) throw new RunError(`${agent} can't run in the background.`);
    const run = make(root, onEvent);
    if (model) run.model = model;
    if (effort) run.effort = effort;
    return run;
  }
}

/** The real agents: Claude Code and Codex, offered when their command is installed. */
export function agentRunner(system: RunSystem, options: { installed?: (agent: string) => boolean; timing?: Timing } = {}): Runner {
  const timing = options.timing ?? TIMING;
  const adapters = new Map<string, RunFactory>([
    ["claude", (root, sink) => new ClaudeRun(root, sink, system, timing)],
    ["codex", (root, sink) => new CodexRun(root, sink, system, timing)],
  ]);
  const installed = options.installed ?? ((agent: string) => system.findCli(BINARIES[agent] ?? agent) !== null);
  return new Runner(adapters, installed);
}

/** The demo's runner: every agent is there, and each run is a short scripted one. */
export function demoRunner(options: DemoOptions = {}): Runner {
  const adapters = new Map<string, RunFactory>(Object.keys(BINARIES).map((agent) =>
    [agent, (root: string, sink: EventSink) => new DemoRun(root, sink, agent, options)]));
  return new Runner(adapters, () => true);
}
