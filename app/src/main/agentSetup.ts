// Settings' questions to the main process: the installed command-line tools, installing Claude Code and Codex, and the
// built-in instructions.
import { tmpdir } from "node:os";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { isAgent, type AgentInstall } from "@shared/agentInstalls";
import { AgentSetupChannel, type CliProvider } from "@shared/agentSetup";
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

/** The Claude Code and Codex terminALL runs, and the user's own grok command. */
export function defaultAgentSetup(home: string, language: () => string, clis: AgentClis, demo = false): AgentSetupDeps {
  const env = cliEnv(process.env);
  const find = (name: string) => {
    if (!isAgent(name)) return findCli(name, env.PATH ?? "", home);
    const path = clis.executable(name);
    return isExecutable(path) ? path : null;
  };
  return {
    tools: { run: spawnCli(env), find, draftsDir: draftsDir(tmpdir()) },
    language, clis, demo,
  };
}

/** The version of each command-line tool, null for one that isn't installed. */
export async function toolVersions({ tools, clis, demo }: Pick<AgentSetupDeps, "tools" | "clis" | "demo">): Promise<Record<CliProvider, string | null>> {
  if (demo) {
    const shown = Object.fromEntries(clis.list().map((i) => [i.agent, `v${i.version}`]));
    return { "claude-code": shown.claude ?? null, codex: shown.codex ?? null, grok: null };
  }
  const [claude, codex, grok] = await Promise.all([cliVersion("claude", tools), cliVersion("codex", tools), cliVersion("grok", tools)]);
  return { "claude-code": claude, codex, grok };
}

export function registerAgentSetupIpc(isOwnPage: (url: string) => boolean, deps: AgentSetupDeps): void {
  const fromPage = (event: IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");

  ipcMain.handle(AgentSetupChannel.tools, async (event): Promise<Record<CliProvider, string | null>> => {
    if (!fromPage(event)) return { "claude-code": null, codex: null, grok: null };
    return toolVersions(deps);
  });
  ipcMain.handle(AgentSetupChannel.grok, (event): Promise<string | null> | null =>
    (fromPage(event) && !deps.demo ? cliVersion("grok", deps.tools) : null));
  ipcMain.handle(AgentSetupChannel.installs, (event): AgentInstall[] => (fromPage(event) ? deps.clis.list() : []));
  ipcMain.handle(AgentSetupChannel.install, async (event, agent: unknown): Promise<string> =>
    (fromPage(event) && isAgent(agent) ? problemText(await deps.clis.install(agent)) : ""));
  ipcMain.handle(AgentSetupChannel.cancelInstall, (event, agent: unknown) => { if (fromPage(event) && isAgent(agent)) deps.clis.cancel(agent); });
  ipcMain.handle(AgentSetupChannel.builtin, (event) => (fromPage(event) ? systemPrompt("", deps.language()) : ""));
}
