import { describe, expect, it } from "vitest";
import { codexChoices, codexModelNames, newestAstra } from "./modelChoices";

describe("the Codex models Settings shows", () => {
  it("start with the astra model with the highest version", () => {
    expect(newestAstra(["gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra", "gpt-6-luna"])).toBe("gpt-6.3-astra");
    expect(newestAstra(["gpt-6-astra", "gpt-6.10-astra", "gpt-6.9-astra"])).toBe("gpt-6.10-astra");
    expect(newestAstra(["gpt-6.2-sol", "gpt-reserve"])).toBe("");
    expect(codexChoices(["gpt-6.2-sol", "gpt-6.3-astra", "gpt-reserve", "codex-auto-review", "gpt-6-luna"]))
      .toEqual(["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna"]);
  });

  it("come from Codex's own list of models, names only", () => {
    const cache = JSON.stringify({ models: [{ slug: "gpt-6.3-astra", description: "x" }, { slug: "gpt-6.2-sol" }, { nope: 1 }] });
    expect(codexModelNames("/h", {}, () => cache)).toEqual(["gpt-6.3-astra", "gpt-6.2-sol"]);
    expect(codexModelNames("/h", {}, () => { throw new Error("none"); })).toEqual([]);
  });
});
