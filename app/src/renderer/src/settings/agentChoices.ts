// Who can supervise agents: Claude Code, Codex or Grok on the user's own plan. The models come from each agent's CLI
// (modelChoices.ts), never from a fixed list.
import type { AgentSettings } from "@shared/settings";

export const PROVIDER_CHOICES: [AgentSettings["provider"], string, string][] = [
  ["claude-code", "Claude Code", "Uses your Claude plan."],
  ["codex", "Codex", "Uses your ChatGPT plan."],
  ["grok", "Grok", "Uses your Grok plan."],
];

/** Each agent's name, and the command it is installed and signed in with. */
export const PROVIDER_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", grok: "Grok" };
export const PROVIDER_COMMANDS: Record<string, string> = { "claude-code": "claude", codex: "codex", grok: "grok" };

export const languageName = (language: string): string => (language === "same" ? "The goal's own language" : language);
