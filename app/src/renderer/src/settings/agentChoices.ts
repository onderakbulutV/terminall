// Who can draft General Agent Chat's prompts, and the models. The two plan-based ones run the official claude
// and codex commands the user is already signed in to; the API one uses a key the user saves.
import type { AgentSettings } from "@shared/settings";

export const PROVIDER_CHOICES: [AgentSettings["provider"], string, string][] = [
  ["claude-code", "Claude Code", "Uses your plan through the claude command. No API key."],
  ["codex", "Codex", "Uses your plan through the codex command. No API key."],
  ["anthropic", "Claude API", "Uses an Anthropic API key, billed to your account."],
  ["fake", "Built-in splitter", "Splits by project name. No AI; nothing leaves this Mac."],
];

export const MODEL_NAMES: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5 (default)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-fable-5-2": "Claude Fable 5.2",
};

export const languageName = (language: string): string => (language === "same" ? "The request's own language" : language);
