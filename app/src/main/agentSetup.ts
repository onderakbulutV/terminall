// Settings › General Agent Chat's questions to the main process: the installed command-line tools, the built-in
// instructions and the API key. The key goes to the Keychain only; it is never sent back to the page.
import { tmpdir } from "node:os";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { AgentSetupChannel, type CliProvider } from "@shared/agentSetup";
import { cliEnv, cliVersion, draftsDir, findCli, isExecutable, spawnCli, type CliTools } from "../core/agent/cli";
import { claudeExecutable } from "./chat/chatIpc";
import { Keychain, type KeyStore } from "../core/agent/keychain";
import { systemPrompt } from "../core/agent/prompts";

export interface AgentSetupDeps {
  keys: KeyStore;
  tools: CliTools;
  /** The saved draft language (the built-in instructions name it). */
  language: () => string;
}

/** The real Keychain, the Claude Code terminALL ships and the user's own codex command. */
export function defaultAgentSetup(home: string, language: () => string): AgentSetupDeps {
  const env = cliEnv(process.env);
  const claude = claudeExecutable();
  const find = (name: string) => (name === "claude" ? (isExecutable(claude) ? claude : null) : findCli(name, env.PATH ?? "", home));
  return {
    keys: new Keychain(),
    tools: { run: spawnCli(env), find, draftsDir: draftsDir(tmpdir()) },
    language,
  };
}

export function registerAgentSetupIpc(isOwnPage: (url: string) => boolean, deps: AgentSetupDeps): void {
  const fromPage = (event: IpcMainInvokeEvent) => isOwnPage(event.senderFrame?.url ?? "");

  ipcMain.handle(AgentSetupChannel.tools, async (event): Promise<Record<CliProvider, string | null>> => {
    if (!fromPage(event)) return { "claude-code": null, codex: null };
    const [claude, codex] = await Promise.all([cliVersion("claude", deps.tools), cliVersion("codex", deps.tools)]);
    return { "claude-code": claude, codex };
  });
  ipcMain.handle(AgentSetupChannel.builtin, (event) => (fromPage(event) ? systemPrompt("", deps.language()) : ""));
  ipcMain.handle(AgentSetupChannel.keyStatus, async (event) =>
    fromPage(event) ? { saved: await deps.keys.hasKey(), available: true } : { saved: false, available: false });
  ipcMain.handle(AgentSetupChannel.saveKey, async (event, key: unknown) => {
    if (!fromPage(event)) return { error: "Keys can only be saved from terminALL's own window." };
    const { ok, why } = await deps.keys.save(typeof key === "string" ? key : "");
    return { error: ok ? "" : why };
  });
  ipcMain.handle(AgentSetupChannel.deleteKey, async (event) => {
    if (fromPage(event)) await deps.keys.delete();
  });
}
