// Who can draft General Agent Chat's prompts, and the models: Claude Code or Codex on the user's own plan.
import type { AgentSettings } from "@shared/settings";

export const PROVIDER_CHOICES: [AgentSettings["provider"], string, string][] = [
  ["claude-code", "Claude Code", "Uses your Claude plan."],
  ["codex", "Codex", "Uses your ChatGPT plan."],
  ["fake", "Built-in splitter", "Splits by project name. No AI; nothing leaves this Mac."],
];

export const MODEL_NAMES: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5 (default)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-fable-5-2": "Claude Fable 5.2",
};

export const languageName = (language: string): string => (language === "same" ? "The request's own language" : language);
