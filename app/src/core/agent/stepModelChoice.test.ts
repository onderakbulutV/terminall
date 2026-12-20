import { describe, expect, it } from "vitest";
import { providerList } from "./modelTesting";
import { stepModels } from "./stepModelChoice";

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

  it("are none when the agent chooses no models", () => {
    expect(stepModels(false, { claude: providerList("claude", ["opus"]) })).toBeNull();
  });
});
