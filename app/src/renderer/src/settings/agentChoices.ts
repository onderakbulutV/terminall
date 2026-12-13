// Who can draft General Agent Chat's prompts, and the models. The two plan-based ones run the official claude
// and codex commands the user is already signed in to; the API one uses a key the user saves.
import type { AgentSettings } from "@shared/settings";

export const PROVIDER_CHOICES: [AgentSettings["provider"], string, string][] = [
  ["claude-code", "Claude Code", "Your Claude plan, through the claude command you're signed in to. Each draft counts toward your plan's usage limits. No API key."],
  ["codex", "Codex", "Your ChatGPT plan, through the codex command you're signed in to. Each draft counts toward your plan's usage limits. No API key."],
  ["anthropic", "Claude API", "An Anthropic API key you add below. Each draft is billed to your Anthropic account."],
  ["fake", "Built-in splitter", "Splits the request by the project names it mentions. No AI, and nothing leaves this Mac."],
];

export const MODEL_NAMES: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5 (default)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
};

export const languageName = (language: string): string => (language === "same" ? "The request's own language" : language);
