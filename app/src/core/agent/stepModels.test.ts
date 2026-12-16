import { describe, expect, it } from "vitest";
import { cleanAgent, cleanModels } from "../config/agentSettings";
import { modelsLine, systemFor } from "./supervisorSystem";

describe("the models an agent may choose for a step", () => {
  it("are kept only when well formed, each once, the Claude ones only among the known", () => {
    expect(cleanModels(["gpt-6.2-sol", " gpt-6.2-sol ", "bad name", "", 7, "gpt-6-astra"])).toEqual(["gpt-6.2-sol", "gpt-6-astra"]);
    expect(cleanModels(["claude-sonnet-5-5", "claude-x"], ["claude-sonnet-5-5"])).toEqual(["claude-sonnet-5-5"]);
    const s = cleanAgent({ step_models: false, claude_models: ["claude-haiku-5-5", "claude-fable-5-2", "nope"], codex_models: ["gpt-6.2-sol"] }).value;
    expect([s.step_models, s.claude_models, s.codex_models]).toEqual([false, ["claude-fable-5-2"], ["gpt-6.2-sol"]]);   // never a smaller one
    expect(cleanAgent({}).value.claude_models).toEqual(["claude-opus-5-5", "claude-fable-5-2"]);
    expect(cleanAgent({}).value.step_models).toBe(true);
    expect(cleanAgent({}).value.step_effort).toBe("high");                                     // high unless set higher
    expect(cleanAgent({ step_effort: "low" }).value.step_effort).toBe("high");               // never lower
    expect(cleanAgent({ step_effort: "max" }).value.step_effort).toBe("max");
  });

  it("are listed in the supervisor's instructions only when it may choose", () => {
    const models = { claude: ["claude-sonnet-5-5"], codex: [] };
    expect(modelsLine(null)).toBe("");
    expect(modelsLine(models)).toContain("- Claude Code: claude-sonnet-5-5");
    expect(modelsLine(models)).toContain("- Codex: none: only its default");
    expect(systemFor({ language: "English", instructions: "", models })).toContain("Models for each step.");
    expect(systemFor({ language: "English", instructions: "" })).not.toContain("Models for each step.");
  });

});
