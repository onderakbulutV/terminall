// Settings' questions to the main process: the installed command-line tools, installing Claude Code and Codex, and the
// built-in instructions.
import { AGENT_IDS, AGENTS, isPackaged, type AgentId } from "@shared/agents";
import { tmpdir } from "node:os";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { type AgentInstall } from "@shared/agentInstalls";
import { AgentSetupChannel } from "@shared/agentSetup";
import { problemText } from "@shared/problems";
import { cliEnv, cliVersion, draftsDir, findCli, isExecutable, spawnCli, type CliTools } from "../core/agent/cli";
import { systemPrompt } from "../core/agent/prompts";
import type { AgentClis } from "./agentClis";

export interface AgentSetupDeps {
  tools: CliTools;
  /** The saved draft language (the built-in instructions name it). */
  language: () => string;
  clis: Pick<AgentClis, "list" | "install" | "cancel">;
  /** The demo starts no CLI: its versions are the ones it shows as installed, without Grok. */
  demo: boolean;
}

/** The copies terminALL runs of the agents it can install, and the user's own of the others. */
export function defaultAgentSetup(home: string, language: () => string, clis: AgentClis, demo = false): AgentSetupDeps {
  const env = cliEnv(process.env);
  const find = (name: string) => {
    if (!isPackaged(name)) return findCli(name, env.PATH ?? "", home);
    const path = clis.executable(name);
    return isExecutable(path) ? path : null;
  };
  return {
    tools: { run: spawnCli(env), find, draftsDir: draftsDir(tmpdir()) },
    language, clis, demo,
  };
}

type Found = Pick<AgentSetupDeps, "tools" | "clis" | "demo">;

/** The version of each agent, null for one that isn't installed. The demo shows only the ones terminALL installs. */
export async function agentVersions({ tools, clis, demo }: Found): Promise<Record<AgentId, string | null>> {
  const shown = demo ? clis.list() : [];
  const versions = await Promise.all(AGENT_IDS.map(async (a) => {
    if (!demo) return [a, await cliVersion(AGENTS[a].command, tools)] as const;
    const kept = shown.find((i) => i.agent === a);
    return [a, kept ? `v${kept.version}` : null] as const;
  }));
  return Object.fromEntries(versions) as Record<AgentId, string | null>;
}

/** The agents that can run now. */
export function installedAgents({ tools, clis, demo }: Found): AgentId[] {
  const ready = new Set<string>(clis.list().filter((i) => i.state === "ready").map((i) => i.agent));
  return AGENT_IDS.filter((a) => (isPackaged(a) ? ready.has(a) : !demo && tools.find(AGENTS[a].command) !== null));
}

export function registerAgentSetupIpc(isOwnPage: (url: string) => boolean, deps: AgentSetupDeps): void {
  const fromPage = (event: IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");

  ipcMain.handle(AgentSetupChannel.versions, (event) => (fromPage(event) ? agentVersions(deps) : {}));
  ipcMain.handle(AgentSetupChannel.installed, (event): AgentId[] => (fromPage(event) ? installedAgents(deps) : []));
  ipcMain.handle(AgentSetupChannel.installs, (event): AgentInstall[] => (fromPage(event) ? deps.clis.list() : []));
  ipcMain.handle(AgentSetupChannel.install, async (event, agent: unknown): Promise<string> =>
    (fromPage(event) && isPackaged(agent) ? problemText(await deps.clis.install(agent)) : ""));
  ipcMain.handle(AgentSetupChannel.cancelInstall, (event, agent: unknown) => { if (fromPage(event) && isPackaged(agent)) deps.clis.cancel(agent); });
  ipcMain.handle(AgentSetupChannel.builtin, (event) => (fromPage(event) ? systemPrompt("", deps.language()) : ""));
}
