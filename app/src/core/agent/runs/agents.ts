// The agents a background run can be, through the same drivers a chat uses.
import { claudeEngine, loadClaudeSdk, type StartQuery } from "../../drivers/claude/claudeEngine";
import { codexEngine, serverWire } from "../../drivers/codex/codexEngine";
import type { RunAgent } from "./driverRun";
import { RunError } from "./errors";
import type { RunSystem } from "./processRun";

/** What the SDK hands a custom spawn. */
interface SdkSpawn {
  command: string;
  args: string[];
  env: Record<string, string | undefined>;
}

/** Claude Code from `executable` ("" the SDK's own); a question goes in its answer, where the user sees it. */
export function claudeAgent(system: RunSystem, executable: string, load: () => Promise<StartQuery> = loadClaudeSdk): RunAgent {
  return {
    name: "claude",
    binary: "claude",
    driver: (spawn) => claudeEngine(load, {
      executable,
      extra: async () => ({
        permissionMode: undefined,                // the user's own default, as in a terminal
        disallowedTools: ["AskUserQuestion"],
        includePartialMessages: false,
        env: system.env(),
        spawnClaudeCodeProcess: (o: SdkSpawn) => spawn(o.command, o.args, o.env),
      }),
    }),
  };
}

/** Codex's server from `executable`. */
export function codexAgent(executable: string): RunAgent {
  return { name: "codex", binary: "codex", driver: (spawn) => codexEngine(serverWire(executable, (command, args) => spawn(command, args))) };
}

/** Why a Grok run stops before it starts: terminALL doesn't have its driver yet. */
export const GROK_NOT_YET = "Grok can't run in the background yet: this version of terminALL can't drive it.";

/** The Grok CLI: known and found on this Mac, but without a driver yet, so a run of it is refused. */
export function grokAgent(): RunAgent {
  return { name: "grok", binary: "grok", driver: () => { throw new RunError(GROK_NOT_YET); } };
}
