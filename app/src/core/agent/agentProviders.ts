// Who drafts and who supervises, from Settings › Agent: asked again for every request and every round, so a
// changed setting or key applies at once. The demo always drafts with the built-in splitter and supervises with
// the scripted supervisor.
import type { AgentSettings } from "../config/agentSettings";
import { AnthropicProvider, type HttpPost } from "./anthropicProvider";
import type { CliTools } from "./cli";
import { ClaudeCodeProvider, type ClaudeSdk } from "./claudeCodeProvider";
import { CodexProvider } from "./codexProvider";
import { FakeProvider } from "./fakeProvider";
import type { KeyStore } from "./keychain";
import type { Provider } from "./plan";
import { ScriptedSupervisor } from "./scriptedSupervisor";
import type { Supervisor } from "./supervisorSystem";
import { homedir } from "node:os";
import { codexDefaultModel, codexModelNames, stepModels } from "./stepModelChoice";

/** Each provider's name as the window shows it. */
export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  fake: "Built-in splitter (no AI)",
  "claude-code": "Claude Code (your subscription)",
  codex: "Codex (your subscription)",
  anthropic: "Claude (your Anthropic API key)",
};

export interface ProviderDeps {
  keys: KeyStore;
  tools: CliTools;
  claude: ClaudeSdk;
  post: HttpPost;
  demo: boolean;
}

/** The provider the settings choose. The API key is read from the Keychain here, never kept. */
export async function providerFor(s: AgentSettings, deps: ProviderDeps): Promise<Provider> {
  if (deps.demo) return new FakeProvider();
  const { instructions, language } = s;
  if (s.provider === "anthropic") {
    return new AnthropicProvider({ apiKey: await deps.keys.load(), post: deps.post, model: s.model, instructions, language });
  }
  if (s.provider === "claude-code") return new ClaudeCodeProvider({ sdk: deps.claude, model: s.model, instructions, language });
  if (s.provider === "codex") return new CodexProvider({ tools: deps.tools, instructions, language });
  return new FakeProvider();
}

/** Who supervises the agents: the provider chosen to draft, or null when it can't (the built-in splitter). */
export async function supervisorFor(s: AgentSettings, deps: ProviderDeps): Promise<Supervisor | null> {
  if (deps.demo) return new ScriptedSupervisor();
  const provider = await providerFor(s, deps);
  const ask = provider.ask?.bind(provider);
  if (!ask) return null;
  const models = stepModels(s.step_models, s.claude_models, s.codex_models, () => codexModelNames(homedir()), codexDefaultModel(homedir()));
  return { label: provider.label, language: s.language, instructions: s.instructions, stepLimit: s.step_limit, models, effort: s.step_effort, ask };
}
