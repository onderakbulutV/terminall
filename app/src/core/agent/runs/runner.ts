// Background runs: a coding agent working on one card without a window. A Runner picks the agent by name, so adding
// an agent is adding its driver here.
import type { AgentId } from "@shared/agents";
import { existsSync } from "node:fs";
import { claudeAgent, codexAgent, grokAgent } from "./agents";
import { askProject } from "../../drivers/askProject";
import { projectTrust, type ProjectTrust } from "../../drivers/projectTrust";
import { DriverRun, type RunAgent } from "./driverRun";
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

/** Where each agent's executable is, whether or not it is installed there yet. */
export type Executables = Record<AgentId, string>;

/** The real agents: Claude Code, Codex and Grok, offered when their executable is there. */
export function agentRunner(system: RunSystem, options: { executables?: Executables; installed?: (agent: string) => boolean;
  timing?: Timing; readable?: string[]; trust?: ProjectTrust } = {}): Runner {
  const timing = options.timing ?? TIMING;
  const exe = options.executables ?? { claude: system.findCli("claude") ?? "", codex: system.findCli("codex") ?? "", grok: system.findCli("grok") ?? "" };
  const agents = [claudeAgent(system, exe.claude, undefined, options.readable), codexAgent(exe.codex), grokAgent(exe.grok)];
  const trust = options.trust ?? projectTrust();
  const adapters = new Map<string, RunFactory>(agents.map((agent) => {
    const asking: RunAgent = { ...agent, driver: (spawn) => askProject(agent.name as AgentId, agent.driver(spawn), trust) };
    return [agent.name, (root: string, sink: EventSink) => new DriverRun(root, sink, system, asking, timing)];
  }));
  const paths: Record<string, string | undefined> = { claude: exe.claude, codex: exe.codex, grok: exe.grok };
  const installed = options.installed ?? ((agent: string) => Boolean(paths[agent]) && existsSync(paths[agent]!));
  return new Runner(adapters, installed);
}

/** The demo's runner: every agent is there, and each run is a short scripted one. */
export function demoRunner(options: DemoOptions = {}): Runner {
  const adapters = new Map<string, RunFactory>(Object.keys(BINARIES).map((agent) =>
    [agent, (root: string, sink: EventSink) => new DemoRun(root, sink, agent, options)]));
  return new Runner(adapters, () => true);
}
