// Who drafts and who supervises, from Settings › Supervisor: asked again for every request and every round, so a
// changed setting or key applies at once. The demo always drafts with the built-in splitter and supervises with
// the scripted supervisor, whoever is set.
import { savedStepModels, type AgentSettings } from "../config/agentSettings";
import type { CliTools } from "./cli";
import { ClaudeCodeProvider, type ClaudeSdk } from "./claudeCodeProvider";
import { CodexProvider } from "./codexProvider";
import { FakeProvider } from "./fakeProvider";
import { GrokProvider } from "./grokProvider";
import type { Provider } from "./plan";
import type { UsageReport } from "./planUsage";
import { ScriptedSupervisor } from "./scriptedSupervisor";
import type { Supervisor } from "./supervisorSystem";
import type { ModelCatalog } from "./modelCatalog";
import { stepModels } from "./stepModelChoice";

/** Each provider's name as the window shows it. */
export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  fake: "Built-in splitter (no AI)",
  "claude-code": "Claude Code (your subscription)",
  codex: "Codex (your subscription)",
  grok: "Grok (your subscription)",
};

export interface ProviderDeps {
  tools: CliTools;
  claude: ClaudeSdk;
  demo: boolean;
  /** What Grok says about its plan's usage. */
  usage?: (report: UsageReport) => void;
  /** The models each CLI lists, for an agent's steps; missing: its steps run with each CLI's default. */
  models?: Pick<ModelCatalog, "lists">;
}

/** The provider the settings choose, with its model ("" its CLI's default). Each draft and round asks again, so a
 *  changed model applies to the next one only. */
export async function providerFor(s: AgentSettings, deps: ProviderDeps): Promise<Provider> {
  if (deps.demo) return new FakeProvider();
  const { instructions, language } = s;
  if (s.provider === "claude-code") return new ClaudeCodeProvider({ sdk: deps.claude, model: s.claude_model, instructions, language });
  if (s.provider === "codex") return new CodexProvider({ tools: deps.tools, model: s.codex_model, instructions, language });
  if (s.provider === "grok") return new GrokProvider({ tools: deps.tools, model: s.grok_model, instructions, language, usage: deps.usage });
  return new FakeProvider();
}

/** Who supervises the agents: the provider chosen to draft, or null when it can't (the built-in splitter). */
export async function supervisorFor(s: AgentSettings, deps: ProviderDeps): Promise<Supervisor | null> {
  if (deps.demo) return new ScriptedSupervisor();
  const provider = await providerFor(s, deps);
  const ask = provider.ask?.bind(provider);
  if (!ask) return null;
  // with step models off every step runs with its CLI's default: no catalog to ask, no effort to check against it
  const lists = s.step_models && deps.models ? await deps.models.lists() : null;
  const models = lists ? stepModels(true, lists, savedStepModels(s)) : null;
  const listed = lists ? stepModels(true, lists) : null;
  return { label: provider.label, language: s.language, instructions: s.instructions, stepLimit: s.step_limit, models,
    effort: s.step_effort, listed, ask };
}
