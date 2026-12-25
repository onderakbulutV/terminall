import { describe, expect, it } from "vitest";
import { ModelCatalog } from "../agent/modelCatalog";
import { demoModelSources } from "./models";

describe("the demo's models", () => {
  it("lists made-up Claude Code and Codex models without any CLI, and no Grok", async () => {
    const catalog = new ModelCatalog({ clock: () => 1000, ...demoModelSources() });
    const lists = await catalog.lists();
    expect(lists.claude).toMatchObject({ status: "ready" });
    expect(lists.claude.models.find((m) => m.isDefault)?.id).toBe("claude-opus-5-6");
    expect(lists.codex.models.map((m) => m.id)).toContain("gpt-6.3-astra");
    expect(lists.grok).toMatchObject({ status: "unavailable", models: [] });
  });
});
