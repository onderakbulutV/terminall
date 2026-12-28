import { describe, expect, it } from "vitest";
import { cleanAgent, cleanModels } from "../config/agentSettings";
import { listed } from "./modelTesting";
import { modelsLine, systemFor } from "./supervisorSystem";

describe("the models an agent may choose for a step", () => {
  it("are kept when well formed, each once, of any family", () => {
    expect(cleanModels(["gpt-6.2-sol", " gpt-6.2-sol ", "bad name", "", 7, "gpt-6-astra"])).toEqual(["gpt-6.2-sol", "gpt-6-astra"]);
    const s = cleanAgent({ step_models: false, claude_models: ["claude-haiku-5-5", "opus", "nope"], codex_models: ["gpt-6.2-sol"],
      grok_models: ["grok-4"] }).value;
    expect([s.step_models, s.claude_models, s.codex_models, s.grok_models])
      .toEqual([false, ["claude-haiku-5-5", "opus", "nope"], ["gpt-6.2-sol"], ["grok-4"]]);
    expect(cleanAgent({}).value.claude_models).toEqual([]);                                     // every listed one
    expect(cleanAgent({}).value.step_models).toBe(true);
    expect(cleanAgent({}).value.step_effort).toBe("high");                                     // high unless set higher
    expect(cleanAgent({ step_effort: "low" }).value.step_effort).toBe("high");               // never lower
    expect(cleanAgent({ step_effort: "max" }).value.step_effort).toBe("max");
  });

  it("are listed in the supervisor's instructions, as each CLI lists them, only when it may choose", () => {
    const models = { claude: [{ id: "opus", label: "Opus 5.5", isDefault: false }, listed("default", true)], codex: [] };
    expect(modelsLine(null)).toBe("");
    expect(modelsLine(models)).toContain("- Claude Code: opus (Opus 5.5) [strongest], default [unclassified, its default]");
    expect(modelsLine({ claude: ["5.6", "4.6"].map((v) => ({ id: `opus-${v}`, label: `Opus ${v}`, isDefault: false })) }))
      .toContain("opus-5.6 (Opus 5.6) [strongest], opus-4.6 (Opus 4.6) [strongest, older version]");
    expect(modelsLine(models)).toContain("- Codex: none listed: only its default");
    expect(modelsLine(models)).not.toContain("- Grok");                          // not installed: not offered
    expect(modelsLine(models)).toContain('or "" to');
    expect(modelsLine({ grok: [listed("grok-4")] })).toContain("- Grok: grok-4 [unclassified]");
    expect(modelsLine(models)).toContain("Planning, reviewing and building steps run only on the strongest models");
    expect(systemFor({ language: "English", instructions: "", models })).toContain("Models for each step");
    expect(systemFor({ language: "English", instructions: "" })).not.toContain("Models for each step");
  });
});
