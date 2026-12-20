// Settings › General Agent Chat's questions to the main process: the installed command-line tools and the built-in
// instructions.
import { tmpdir } from "node:os";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { AgentSetupChannel, type CliProvider } from "@shared/agentSetup";
import { cliEnv, cliVersion, draftsDir, findCli, isExecutable, spawnCli, type CliTools } from "../core/agent/cli";
import { claudeExecutable } from "./chat/chatIpc";
import { systemPrompt } from "../core/agent/prompts";

export interface AgentSetupDeps {
  tools: CliTools;
  /** The saved draft language (the built-in instructions name it). */
  language: () => string;
}

/** The Claude Code terminALL ships and the user's own codex and grok commands. */
export function defaultAgentSetup(home: string, language: () => string): AgentSetupDeps {
  const env = cliEnv(process.env);
  const claude = claudeExecutable();
  const find = (name: string) => (name === "claude" ? (isExecutable(claude) ? claude : null) : findCli(name, env.PATH ?? "", home));
  return {
    tools: { run: spawnCli(env), find, draftsDir: draftsDir(tmpdir()) },
    language,
  };
}

export function registerAgentSetupIpc(isOwnPage: (url: string) => boolean, deps: AgentSetupDeps): void {
  const fromPage = (event: IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");

  ipcMain.handle(AgentSetupChannel.tools, async (event): Promise<Record<CliProvider, string | null>> => {
    if (!fromPage(event)) return { "claude-code": null, codex: null, grok: null };
    const [claude, codex, grok] = await Promise.all([cliVersion("claude", deps.tools), cliVersion("codex", deps.tools),
      cliVersion("grok", deps.tools)]);
    return { "claude-code": claude, codex, grok };
  });
  ipcMain.handle(AgentSetupChannel.builtin, (event) => (fromPage(event) ? systemPrompt("", deps.language()) : ""));
}
