import { describe, expect, it } from "vitest";
import { providerList } from "./modelTesting";
import { effortFor, stepModels } from "./stepModelChoice";

describe("the models an agent's steps may run with", () => {
  it("are the ones each CLI lists now, whatever their names", () => {
    const models = stepModels(true, {
      claude: providerList("claude", ["default", "opus", "sonnet"]), codex: providerList("codex", ["gpt-7-nova"]),
      grok: providerList("grok", ["grok-4"]),
    });
    expect(models?.claude?.map((m) => m.id)).toEqual(["default", "opus", "sonnet"]);       // no fixed family, no first forced
    expect(models?.codex?.map((m) => m.id)).toEqual(["gpt-7-nova"]);
    expect(models?.grok?.map((m) => m.id)).toEqual(["grok-4"]);
  });

  it("keep a stale list, offer only the default without one, and leave out a CLI that isn't installed", () => {
    const models = stepModels(true, {
      claude: providerList("claude", ["opus"], "stale"), codex: providerList("codex", [], "default-only"),
      grok: providerList("grok", [], "unavailable"),
    });
    expect(models).toEqual({ claude: [{ id: "opus", label: "opus", isDefault: false }], codex: [] });
  });

  it("are narrowed to each worker's saved models, an empty saved list allowing every listed one", () => {
    const lists = { claude: providerList("claude", ["opus", "sonnet", "haiku"]), codex: providerList("codex", ["gpt-7-nova", "gpt-7-mini"]),
      grok: providerList("grok", ["grok-4", "grok-code-fast-1"]) };
    const models = stepModels(true, lists, { claude: ["sonnet", "claude-opus-5-5"], codex: [], grok: ["grok-4"] });
    expect(models?.claude?.map((m) => m.id)).toEqual(["sonnet"]);               // a saved id it doesn't list isn't offered
    expect(models?.codex?.map((m) => m.id)).toEqual(["gpt-7-nova", "gpt-7-mini"]);
    expect(models?.grok?.map((m) => m.id)).toEqual(["grok-4"]);
    expect(stepModels(true, lists, { claude: ["claude-opus-5-5"] })?.claude).toEqual([]);   // only its default then
    expect(stepModels(true, lists)?.claude?.map((m) => m.id)).toEqual(["opus", "sonnet", "haiku"]);
  });

  it("leave out an effort the step's model doesn't support, and keep one that isn't known", () => {
    const listed = { claude: [{ id: "opus", label: "Opus", isDefault: true, efforts: ["high", "xhigh", "max"] },
      { id: "haiku", label: "Haiku", isDefault: false, efforts: ["high"] }, { id: "sonnet", label: "Sonnet", isDefault: false }] };
    expect(effortFor(listed, "claude", "opus", "max")).toBe("max");
    expect(effortFor(listed, "claude", "haiku", "max")).toBe("");
    expect(effortFor(listed, "claude", "", "xhigh")).toBe("xhigh");                         // its CLI's default: opus
    expect(effortFor({ claude: [{ ...listed.claude[1], isDefault: true }] }, "claude", "", "max")).toBe("");
    expect(effortFor(listed, "claude", "sonnet", "max")).toBe("max");                        // its efforts aren't listed
    expect(effortFor(listed, "codex", "gpt-7", "max")).toBe("max");
    expect(effortFor(listed, "", "", "max")).toBe("max");                                    // any worker
    expect(effortFor(null, "claude", "haiku", "max")).toBe("max");
  });

  it("are none when the agent chooses no models", () => {
    expect(stepModels(false, { claude: providerList("claude", ["opus"]) })).toBeNull();
  });
});
