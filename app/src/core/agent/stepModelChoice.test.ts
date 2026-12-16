import { describe, expect, it } from "vitest";
import { codexChoices, codexModelNames, newestAstra, stepModels } from "./stepModelChoice";

describe("Codex's newest astra model", () => {
  it("is the astra model with the highest version", () => {
    expect(newestAstra(["gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra", "gpt-6-luna"])).toBe("gpt-6.3-astra");
    expect(newestAstra(["gpt-6-astra", "gpt-6.10-astra", "gpt-6.9-astra"])).toBe("gpt-6.10-astra");
    expect(newestAstra(["gpt-6.2-sol", "gpt-reserve"])).toBe("");
  });

  it("comes from Codex's own list of models, names only", () => {
    const cache = JSON.stringify({ models: [{ slug: "gpt-6.3-astra", description: "x" }, { slug: "gpt-6.2-sol" }, { nope: 1 }] });
    expect(codexModelNames("/h", {}, () => cache)).toEqual(["gpt-6.3-astra", "gpt-6.2-sol"]);
    expect(codexModelNames("/h", {}, () => { throw new Error("none"); })).toEqual([]);
  });

  it("are strong ones only: Opus first for Claude Code, and the newest astra for Codex while none is listed", () => {
    const names = () => ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6-luna"];
    expect(stepModels(true, ["claude-fable-5-2", "claude-opus-5-5"], [], names, "gpt-6.2-sol")).toEqual({
      claude: ["claude-opus-5-5", "claude-fable-5-2"], codex: ["gpt-6.3-astra"],
      plan: { claude: ["claude-opus-5-5", "claude-sonnet-5-5"], codex: ["gpt-6.2-sol", "gpt-6.3-astra"] },   // planning's own
    });
    expect(stepModels(true, ["claude-opus-5-5"], ["gpt-6.2-sol", "gpt-gone"], names))      // switched on, and still listed
      .toMatchObject({ claude: ["claude-opus-5-5"], codex: ["gpt-6.3-astra", "gpt-6.2-sol"] });
    expect(codexChoices(["gpt-6.2-sol", "gpt-6.3-astra", "gpt-reserve", "codex-auto-review", "gpt-6-luna"]))
      .toEqual(["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna"]);
    expect(stepModels(false, ["claude-opus-5-5"], [], names)).toBeNull();
  });
});
