// The models the demo's agents list: made up for the demo world, so its settings look as they would on a Mac with
// Claude Code and Codex signed in. Nothing is asked of a real CLI. Grok isn't installed in the demo.
import type { AgentModel, ModelProvider } from "@shared/agentModels";
import type { CatalogDeps } from "../agent/modelCatalog";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const model = (id: string, label: string, isDefault = false): AgentModel => ({ id, label, isDefault, efforts: [...EFFORTS] });

export const DEMO_MODELS: Record<ModelProvider, AgentModel[]> = {
  claude: [model("claude-opus-5-6", "Opus 5.6", true), model("claude-opus-5-5", "Opus 5.5"), model("claude-fable-5-2", "Fable 5.2"),
    model("claude-sonnet-5-6", "Sonnet 5.6"), model("claude-sonnet-5-5", "Sonnet 5.5"), model("claude-haiku-5-5", "Haiku 5.5"),
    model("claude-fable-5-1", "Fable 5.1"), model("claude-opus-5", "Opus 5"), model("claude-sonnet-5", "Sonnet 5"), model("claude-haiku-4-5", "Haiku 4.5")],
  codex: [model("gpt-6.3-astra", "GPT-6.3 Astra"), model("gpt-6.2-sol", "GPT-6.2 Sol", true), model("gpt-6.1-terra", "GPT-6.1 Terra"),
    model("gpt-6-luna", "GPT-6 Luna"), model("gpt-6.2-astra", "GPT-6.2 Astra"), model("gpt-6.1-sol", "GPT-6.1 Sol")],
  grok: [],
};

/** Where the demo's catalog finds its models: Claude Code and Codex with their made-up lists, no Grok. */
export const demoModelSources = (): Pick<CatalogDeps, "discover" | "locate"> => ({
  locate: (provider) => (provider === "grok" ? null : { path: `/demo/${provider}`, version: "demo" }),
  discover: {
    claude: async () => DEMO_MODELS.claude.map((m) => ({ ...m })),
    codex: async () => DEMO_MODELS.codex.map((m) => ({ ...m })),
    grok: async () => [],
  },
});
