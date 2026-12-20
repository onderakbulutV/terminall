// Background runs: a coding agent working on one card without a window. A Runner picks the agent by name, so adding
// an agent is adding its driver here.
import { existsSync } from "node:fs";
import { claudeAgent, codexAgent, GROK_NOT_YET, grokAgent } from "./agents";
import { DriverRun } from "./driverRun";
import { RunError } from "./errors";
import type { BackgroundRun, EventSink } from "./events";
import { DemoRun, type DemoOptions } from "./fake";
import { TIMING, type RunSystem, type Timing } from "./processRun";

/** Makes a run of one agent in a folder. */
export type RunFactory = (root: string, onEvent: EventSink) => BackgroundRun;

/** The command each agent runs as. */
export const BINARIES: Readonly<Record<string, string>> = { claude: "claude", codex: "codex", grok: "grok" };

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

/** Where each agent's executable is: the ones terminALL ships ("" for Claude Code: its SDK's own), and the user's
 *  own Grok ("" when it isn't installed). */
export interface Executables {
  claude: string;
  codex: string;
  grok: string;
}

/** The agents that are known and may be found, but can't run yet: why a run of each is refused. */
const NOT_YET: Readonly<Record<string, string>> = { grok: GROK_NOT_YET };

/** The real agents: Claude Code, Codex and Grok, offered when their executable is there. */
export function agentRunner(system: RunSystem, options: { executables?: Executables; installed?: (agent: string) => boolean;
  timing?: Timing } = {}): Runner {
  const timing = options.timing ?? TIMING;
  const exe = options.executables ?? { claude: "", codex: system.findCli("codex") ?? "", grok: system.findCli("grok") ?? "" };
  const agents = [claudeAgent(system, exe.claude), codexAgent(exe.codex), grokAgent()];
  const adapters = new Map<string, RunFactory>(agents.map((agent) =>
    [agent.name, (root: string, sink: EventSink) => {
      if (NOT_YET[agent.name]) throw new RunError(NOT_YET[agent.name]);
      return new DriverRun(root, sink, system, agent, timing);
    }]));
  const paths: Record<string, string | undefined> = { claude: exe.claude, codex: exe.codex, grok: exe.grok };
  const there = (path: string, own: boolean): boolean => (path ? existsSync(path) : own);
  const installed = options.installed ?? ((agent: string) => there(paths[agent] ?? "", agent === "claude"));
  return new Runner(adapters, installed);
}

/** The demo's runner: every agent is there, and each run is a short scripted one. */
export function demoRunner(options: DemoOptions = {}): Runner {
  const adapters = new Map<string, RunFactory>(Object.keys(BINARIES).map((agent) =>
    [agent, (root: string, sink: EventSink) => new DemoRun(root, sink, agent, options)]));
  return new Runner(adapters, () => true);
}
