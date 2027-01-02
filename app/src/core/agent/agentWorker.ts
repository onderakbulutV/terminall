// Builds the agents for the dashboard's thread, from what it starts with: the agent
// settings, where the cards and agent types are kept, and whether this is the demo (the built-in splitter, the
// scripted supervisor and scripted background runs; nothing reaches a real agent).
import { NOTES_FOLDER, notesFolder, ProjectNotes, realPath } from "./notes/projectNotes";
import { projectTrust, trustPath } from "../drivers/projectTrust";
import { isPackaged, supervisorId } from "@shared/agents";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { SessionNotice } from "@shared/notifications";
import { defaultAgent, type AgentSettings } from "../config/agentSettings";
import type { Dashboard } from "../dashboard";
import type { GitRoots } from "../git/root";
import type { CoreSettings } from "../settings";
import type { TtyProcessTable } from "../system/processes";
import { providerFor, supervisorFor, type ProviderDeps } from "./agentProviders";
import { GrokUsage } from "./grokUsage";
import { OVER } from "./missions";
import { AgentService } from "./agentService";
import { appTerminals, dashboardWorld, MainRequests, type TerminalOp } from "./agentWorld";
import { AgentChat } from "./chat";
import { cliEnv, draftsDir, findCli, isDraftDir, isExecutable, spawnCli, workDir } from "./cli";
import { demoModelSources } from "../demo/models";
import { cliSources, ModelCatalog } from "./modelCatalog";
import type { ModelQuery } from "./modelDiscovery";
import { agentRunner, demoRunner, realSystem, type Executables } from "./runs";
import { loadClaudeSdk } from "../drivers/claude/claudeEngine";
import type { ClaudeQuery } from "./claudeCodeProvider";
import { realPaths } from "./safetyPaths";
import { limitWindows } from "../codex/limits";
import { shellCheckRunner } from "./doneChecks";
import { diskStepFiles } from "./stepFiles";
import { Agents } from "./supervisor";
import { TerminalWriter } from "./terminalWriter";
import { AgentTypes } from "./typesStore";
import type { GitHubClient } from "../github/gh";
import { Deliveries } from "./delivery/delivery";
import { helperTrees } from "./helperTrees";
import { pieceJoins } from "./pieceJoin";
import { pieceTrees } from "./pieceTrees";
import { PortBlocks } from "./portBlocks";
import { TERMINALL } from "./protocol";
import { deliveryGit, demoDeliveryGit } from "./delivery/deliveryGit";
import { userInfo } from "node:os";

/** What the thread starts the chat with (part of its workerData). */
export interface AgentInit {
  settings: AgentSettings;
  inboxPath: string | null;          // agent-inbox.json next to the window's settings (null: kept in memory)
  typesPath: string | null;          // agent-types.json
  executables?: Executables;         // the agents terminALL runs, for background runs
  version?: string;                  // the app's version, told to a CLI asked for its models
}

export interface AgentWorkerDeps {
  init: AgentInit | undefined;
  demo: boolean;
  home: string;
  dashboard: Dashboard;
  git: GitRoots;
  settings: CoreSettings;            // notifications on or off, and their sound
  terminalOnTty: () => ReadonlyMap<string, string>;
  ttyProcesses: TtyProcessTable;
  /** The folders the app's terminals are in (pid -> folder), so a repository with only a plain terminal is a project. */
  terminalFolders: () => ReadonlyMap<number, string>;
  /** The workspaces' folders, projects too even before anything runs in them. */
  workspaceFolders?: () => readonly string[];
  /** Asks the main process about one of its terminals; the answer comes to `requests.answered`. */
  postTerminal: (id: number, op: TerminalOp) => void;
  notify: (notice: SessionNotice) => void;
  /** GitHub through the user's own gh sign-in (the demo's is made up), for delivering an agent's work. */
  github?: GitHubClient;
}

export interface AgentWorker {
  service: AgentService;
  requests: MainRequests;
  /** The models each CLI lists, discovered when first asked. */
  models: ModelCatalog;
  /** Keeps what the plans say of themselves known while agents work. */
  checkPlans(): void;
}

/** The notes, and the files that say what agents may do and what you allowed, where they are and where a link leads. */
function ownFiles(inboxPath: string): string[] {
  const folder = dirname(inboxPath);
  const names = [NOTES_FOLDER, basename(inboxPath), "agent-types.json", "desktop.json", "config.toml", basename(trustPath(inboxPath))];
  return [...new Set([folder, realPath(folder)])].flatMap((f) => names.map((n) => join(f, n)));
}

const FOLDERS_EVERY = 10;      // seconds the terminals' folders are reused (lsof is asked at most this often)

/** `read`, its answer reused for `every` seconds. */
function cached<T>(read: () => T, every: number, clock: () => number): () => T {
  let last: { at: number; value: T } | null = null;
  return () => {
    if (!last || clock() - last.at > every) last = { at: clock(), value: read() };
    return last.value;
  };
}

export function startAgentWorker(deps: AgentWorkerDeps): AgentWorker {
  const { demo, home } = deps;
  const clock = () => Date.now() / 1000;
  const drafts = draftsDir(tmpdir());
  deps.dashboard.hide = (cwd) => isDraftDir(cwd, drafts);      // a draft in progress isn't one of your sessions
  const env = cliEnv(process.env);
  const exe = deps.init?.executables;
  // Claude Code and Codex are the copies terminALL runs, which may not be installed yet
  const find = (name: string): string | null => {
    if (!exe || !isPackaged(name)) return findCli(name, env.PATH ?? "", home);
    return isExecutable(exe[name]) ? exe[name] : null;
  };
  const tools = { run: spawnCli(env), find, draftsDir: drafts };
  // the demo lists made-up models and never starts a CLI to ask
  const models = new ModelCatalog({
    clock,
    ...(demo ? demoModelSources() : cliSources({
      executables: deps.init?.executables, tools, env, cwd: () => workDir(drafts), version: deps.init?.version ?? "0",
      loadClaude: () => loadClaudeSdk<ModelQuery>(),
    })),
  });
  const providerDeps: ProviderDeps = {
    demo, tools, models, usage: (report) => chat.usage.record(report, clock()),
    claude: { load: () => loadClaudeSdk<ClaudeQuery>(), executable: deps.init?.executables?.claude ?? "", env, draftsDir: drafts,
      usage: (report) => chat.usage.record(report, clock()) },
  };
  let service: AgentService | null = null;
  const settings = (): AgentSettings => service?.settings() ?? deps.init?.settings ?? defaultAgent();
  const requests = new MainRequests(deps.postTerminal);
  // steps longer than the limit and agents' plans go whole to files next to the settings, outside every project
  const stepsDir = deps.init?.inboxPath ? join(dirname(deps.init.inboxPath), "agent-steps") : "";
  const helpersDir = deps.init?.inboxPath ? join(dirname(deps.init.inboxPath), "agent-helpers") : "";
  const piecesDir = deps.init?.inboxPath ? join(dirname(deps.init.inboxPath), "agent-worktrees") : "";
  const trust = projectTrust(trustPath(deps.init?.inboxPath));
  const chat = new AgentChat({
    world: dashboardWorld(deps.dashboard, deps.git, clock, deps.terminalOnTty, cached(() => [...deps.terminalFolders().values(), ...(deps.workspaceFolders?.() ?? [])], FOLDERS_EVERY, clock)),
    writer: new TerminalWriter(appTerminals(requests.ask, deps.terminalOnTty, deps.ttyProcesses)),
    provider: () => providerFor(settings(), providerDeps),
    clock, sleep: (s) => new Promise((resolve) => setTimeout(resolve, s * 1000)),
    rules: () => settings().rules,
    inboxPath: deps.init?.inboxPath ?? null,
    runner: demo ? demoRunner() : agentRunner(realSystem(process.env, home), { executables: deps.init?.executables,
      readable: stepsDir ? [stepsDir] : [], trust }),
    home,
  });
  const agents = new Agents({ chat, supervisor: (standIn) => supervisorFor(standIn ? { ...settings(), provider: supervisorId(standIn) }
    : settings(), providerDeps),
    types: new AgentTypes(deps.init?.typesPath ?? null), paths: realPaths(home), notes: new ProjectNotes(notesFolder(deps.init?.inboxPath), home),
    own: deps.init?.inboxPath ? ownFiles(deps.init.inboxPath) : [],
    stepFiles: stepsDir ? diskStepFiles(stepsDir) : undefined,
    // the demo never runs a command: its checks pass
    checks: { commands: () => settings().checks, runner: demo ? { run: async () => ({ code: 0, output: "", timedOut: false }) }
      : shellCheckRunner() },
    limits: () => ({ agentMinutes: settings().agent_minutes, stepMinutes: settings().step_minutes, supervisor: settings().provider,
      codexWindows: limitWindows(deps.dashboard.codexLimits, clock()) }),
    // read-only helpers work in copies next to the settings, outside every project
    helpers: helpersDir ? { create: (agent, root, onEvent) => chat.runner.create(agent, root, onEvent), trees: helperTrees(helpersDir),
      on: () => settings().helpers } : undefined,
    // never swept: a worktree left there may hold the only copy of a step's work
    sideBySide: piecesDir ? { trees: pieceTrees(piecesDir, home), joins: pieceJoins(), ports: new PortBlocks(), on: () => settings().side_by_side }
      : undefined });
  if (helpersDir) void helperTrees(helpersDir).sweep(chat.known().map((p) => p.root)).catch(() => undefined);   // left by an earlier run
  const notify = (title: string, message: string) => {
    if (deps.settings.notify && !demo) {
      deps.notify({ title, message, sound: deps.settings.notifySound, tty: "", group: "terminall-agent" });   // no session
    }
  };
  // terminALL pushes an agent's branch and opens its pull request only when you ask; the demo pushes nothing
  const deliveries = deps.github ? new Deliveries({ find: (id) => agents.find(id), save: () => chat.save(),
    reply: (id, text) => agents.reply(id, text, TERMINALL) }, {
    git: demo ? demoDeliveryGit() : deliveryGit(), github: deps.github, who: { home, user: demo ? "" : userName() },
    style: () => settings().commit_rules, watchAsks: () => settings().watch_asks,
    tell: (title, message, severity) => {
      service?.notices.say(message, severity, 8, title);
      notify(title, message);
    },
  }) : undefined;
  service = new AgentService({ chat, agents, demo, models, settings: deps.init?.settings ?? defaultAgent(), notify, deliveries, ...(demo ? {} : { trust }) });
  const grok = new GrokUsage(tools, (report) => chat.usage.record(report, clock()), clock);
  return { service, requests, models,
    checkPlans: () => { if (!demo && agents.missions.some((m) => !m.paused && !OVER.includes(m.state))) grok.refresh(); } };
}

/** This Mac's user name ("" when it can't be read). */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return "";
  }
}
