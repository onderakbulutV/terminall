// The agents a background run can be, through the same drivers a chat uses.
import { claudeEngine, loadClaudeSdk, type StartQuery } from "../../drivers/claude/claudeEngine";
import { codexEngine, serverWire } from "../../drivers/codex/codexEngine";
import { grokEngine } from "../../drivers/grok/grokEngine";
import { grokWire } from "../../drivers/grok/grokWire";
import { claudeFence } from "./fence";
import type { RunAgent } from "./driverRun";
import type { RunSystem } from "./processRun";

/** What the SDK hands a custom spawn. */
interface SdkSpawn {
  command: string;
  args: string[];
  env: Record<string, string | undefined>;
}

/** Claude Code's tools that can change files or run anything, left out of a run that may only read: it keeps its
 *  reading tools (Read, Grep, Glob), so a command your settings allow can't run in it either. */
export const READ_ONLY_DENIED = ["Edit", "Write", "NotebookEdit", "Bash", "PowerShell", "Agent", "mcp__*"];

/** A step's own sub-agents run with the model chosen for the step, not a weaker one of their own ("" changes nothing). */
export function pinSubagents(env: Record<string, string>, model: string): Record<string, string> {
  return model ? { ...env, CLAUDE_CODE_SUBAGENT_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" } : env;
}

/** Claude Code from `executable` ("" the SDK's own); a question goes in its answer, where the user sees it. It may
 *  read `readable` (the agents' step and plan files) without asking. */
export function claudeAgent(system: RunSystem, executable: string, load: () => Promise<StartQuery> = loadClaudeSdk,
  readable: string[] = []): RunAgent {
  return {
    name: "claude",
    binary: "claude",
    driver: (spawn) => claudeEngine(load, {
      executable,
      extra: async (_cwd, start) => ({
        permissionMode: undefined,                // the user's own default, as in a terminal
        // a run that may only read gets none of the tools that edit files
        disallowedTools: ["AskUserQuestion", ...(start.readOnly ? READ_ONLY_DENIED : [])],
        ...(readable.length ? { additionalDirectories: readable } : {}),
        ...(start.fence ? claudeFence(start.fence) : {}),
        includePartialMessages: false,
        env: pinSubagents(system.env(), start.model ?? ""),
        spawnClaudeCodeProcess: (o: SdkSpawn) => spawn(o.command, o.args, o.env),
      }),
    }),
  };
}

/** Codex's server from `executable`. */
export function codexAgent(executable: string): RunAgent {
  return { name: "codex", binary: "codex", driver: (spawn) => codexEngine(serverWire(executable, (command, args) => spawn(command, args))) };
}

/** The Grok CLI from `executable`, through its agent: it asks before each step. */
export function grokAgent(executable: string): RunAgent {
  return { name: "grok", binary: "grok", driver: (spawn) => grokEngine(grokWire(executable, (command, args) => spawn(command, args))) };
}
