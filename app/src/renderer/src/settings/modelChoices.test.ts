import { describe, expect, it } from "vitest";
import { olderModels } from "@shared/modelTiers";
import type { ProviderModels } from "@shared/agentModels";
import { canSwitchOff, draftChoices, isDraftingCli, listStatus, modelLabel, splitOlder, stepRows, switchStepModel } from "./modelChoices";

const list = (status: ProviderModels["status"], ids: string[] = [], defaultId = ""): ProviderModels => ({ provider: "claude", status,
  models: ids.map((id) => ({ id, label: id.toUpperCase(), isDefault: id === defaultId })), checkedAt: 3600, problem: "SECRET-PROBLEM" });

describe("a drafting model's choices", () => {
  it("offers the CLI default first, then every listed model, by the names its CLI gives", () => {
    expect(draftChoices(list("ready", ["m-a", "m-b"], "m-a"), "m-b")).toEqual([
      { id: "", label: "CLI default (M-A)", listed: true }, { id: "m-a", label: "M-A", listed: true }, { id: "m-b", label: "M-B", listed: true }]);
    expect(draftChoices(undefined, "")).toEqual([{ id: "", label: "CLI default", listed: true }]);     // loading
  });

  it("keeps a saved model its CLI doesn't list now, marked", () => {
    expect(draftChoices(list("ready", ["m-a"]), "m-gone").at(-1)).toEqual({ id: "m-gone", label: "m-gone (not listed now)", listed: false });
    expect(draftChoices(list("unavailable"), "m-gone").map((c) => c.id)).toEqual(["", "m-gone"]);
    // while the list loads, a saved model isn't marked, and no step model can be switched yet
    expect(draftChoices(undefined, "m-saved")).toEqual([{ id: "", label: "CLI default", listed: true }, { id: "m-saved", label: "m-saved", listed: true }]);
    expect(stepRows(undefined, ["m-saved"])).toEqual([]);
  });

  it("names a model by its CLI's list, else by its id", () => {
    expect(modelLabel("m-a", list("ready", ["m-a"]).models)).toBe("M-A");
    expect(modelLabel("m-z", list("ready", ["m-a"]).models)).toBe("m-z");
    expect(modelLabel("")).toBe("CLI default");
    expect(["claude-code", "codex", "grok", "fake", "toString"].map(isDraftingCli)).toEqual([true, true, true, false, false]);
  });
});

describe("older models", () => {
  const model = (id: string, label: string, older?: true) => ({ id, label, isDefault: false, ...(older ? { older } : {}) });
  const models = [model("opus", "Opus 5.6"), model("claude-opus-5-5", "Opus 5.5"), model("haiku", "Haiku 5.5"),
    model("old-one", "Fable 5.1", true), model("opus[1m]", "Opus 5.6 (1M context)"), model("code-fast", "Code Fast")];

  it("are those with a newer version listed and those the CLI calls older", () => {
    expect([...olderModels(models)]).toEqual(["claude-opus-5-5", "old-one"]);
    const names = ["GPT-6.3-Astra", "GPT-6.2-Astra", "GPT-6.2-Sol", "GPT-6.1 Terra", "GPT-6.1-Sol", "GPT-6-Luna", "GPT-5.6-Luna"];
    expect([...olderModels(names.map((n) => model(n, n)))]).toEqual(["GPT-6.2-Astra", "GPT-6.1-Sol", "GPT-5.6-Luna"]);
    expect(olderModels([model("a", "Opus 5", true)]).size).toBe(0);                  // never every model
  });

  it("stay behind their own row, except the chosen one", () => {
    const ready: ProviderModels = { provider: "claude", status: "ready", models, checkedAt: 1, problem: "" };
    const ids = (chosen: string) => { const s = splitOlder(draftChoices(ready, chosen), chosen); return [s.current.map((c) => c.id), s.older.map((c) => c.id)]; };
    expect(ids("")).toEqual([["", "opus", "haiku", "opus[1m]", "code-fast"], ["claude-opus-5-5", "old-one"]]);
    expect(ids("old-one")).toEqual([["", "opus", "haiku", "old-one", "opus[1m]", "code-fast"], ["claude-opus-5-5"]]);
    expect(ids("gone")[0].at(-1)).toBe("gone");
    expect(splitOlder(stepRows(ready, ["opus", "old-one"])).older.map((r) => [r.id, r.allowed])).toEqual([["claude-opus-5-5", false], ["old-one", true]]);
  });
});

describe("a worker's step models", () => {
  const ready = list("ready", ["m-a", "m-b", "m-c"]);

  it("allows every listed model while nothing is saved, and lists a saved one its CLI doesn't list now", () => {
    expect(stepRows(ready, []).map((r) => [r.id, r.allowed, r.listed])).toEqual([["m-a", true, true], ["m-b", true, true], ["m-c", true, true]]);
    expect(stepRows(ready, ["m-b", "m-old"]).map((r) => [r.id, r.allowed, r.listed])).toEqual([
      ["m-a", false, true], ["m-b", true, true], ["m-c", false, true], ["m-old", true, false]]);
  });

  it("writes the others out when one is switched off, and goes back to every listed one when all are on again", () => {
    const off = switchStepModel([], stepRows(ready, []), "m-b", false);
    expect(off).toEqual(["m-a", "m-c"]);
    expect(switchStepModel(off, stepRows(ready, off), "m-b", true)).toEqual([]);
    expect(switchStepModel(["m-a", "m-old"], stepRows(ready, ["m-a", "m-old"]), "m-old", false)).toEqual(["m-a"]);
  });

  it("never switches off the last allowed model, as an empty list would allow them all", () => {
    const rows = stepRows(ready, ["m-a"]);
    expect(canSwitchOff(rows, "m-a")).toBe(false);
    expect(canSwitchOff(rows, "m-b")).toBe(true);                                    // off already
    expect(switchStepModel(["m-a"], rows, "m-a", false)).toEqual(["m-a"]);
    // with no list, a saved model can go: only the CLI default is offered either way
    const none = stepRows(list("default-only"), ["m-old"]);
    expect(switchStepModel(["m-old"], none, "m-old", false)).toEqual([]);
  });
});

describe("how far a list can be trusted", () => {
  const at = (s: number) => `t${s}`;
  it("says nothing for a fresh list and one line for each other state", () => {
    expect(listStatus(list("ready", ["m-a"]), false, at)).toBe("");
    expect(listStatus(undefined, true, at)).toBe("Looking for its models…");
    expect(listStatus(undefined, false, at)).toMatch(/couldn't be read/);
    expect(listStatus(list("stale", ["m-a"]), false, at)).toBe("Couldn't ask it again, so these are the models it listed at t3600.");
    expect(listStatus(list("default-only"), false, at)).toMatch(/only its own default is offered/);
    expect(listStatus(list("unavailable"), false, at)).toMatch(/^Not installed on this Mac/);
    expect(listStatus(list("stale", ["m-a"]), false, at)).not.toContain("SECRET");  // the problem isn't shown raw
  });
});
