import { describe, expect, it } from "vitest";
import type { LibraryEntry } from "@shared/library";
import { addStep, duplicateDraft, kindLine, missingParams, rankEntries, removeStep, stepWaits, toSave, withKind, newDraft } from "./libraryModel";

const entry = (over: Partial<LibraryEntry>): LibraryEntry =>
  ({ id: "e1", name: "Tests", kind: "prompt", text: "Run {{what:the tests}} in {{where}}", description: "", tags: [], steps: [],
    params: [{ name: "what", default: "the tests" }, { name: "where", default: null }], ...over });

describe("the Library view", () => {
  it("finds entries by name first, then by their text", () => {
    const a = entry({ id: "a", name: "git status", kind: "command", text: "git status --short" });
    const b = entry({ id: "b", name: "Review", text: "Review the status page" });
    expect(rankEntries("", [a, b]).map((e) => e.id)).toEqual(["a", "b"]);
    expect(rankEntries("status", [b, a]).map((e) => e.id)).toEqual(["a", "b"]);
    expect(rankEntries("zzz", [a, b])).toEqual([]);
  });

  it("knows which parameters still need a value", () => {
    expect(missingParams(entry({}), {})).toEqual(["where"]);
    expect(missingParams(entry({}), { where: "  " })).toEqual(["where"]);
    expect(missingParams(entry({}), { where: "api" })).toEqual([]);
  });

  it("says what an entry is for and what each chain step waits for", () => {
    expect(kindLine(entry({ description: "A read-only review" }))).toBe("Prompt — for a Claude Code or Codex session · A read-only review");
    expect(kindLine(entry({ kind: "command" }))).toBe("Command — for a terminal");
    expect(stepWaits({ agent: "codex", text: "", after: -1 }, 0)).toBe("");
    expect(stepWaits({ agent: "claude", text: "", after: 0 }, 1)).toBe(" (gets the previous step's answer)");
    expect(stepWaits({ agent: "claude", text: "", after: 0 }, 2)).toBe(" (gets step 1's answer)");
  });

  it("starts drafts: a copy has no id, a new chain has two steps", () => {
    const copy = duplicateDraft(entry({ kind: "chain", steps: [{ agent: "codex", text: "a", after: -1 }] }));
    expect(copy).toMatchObject({ id: undefined, name: "Tests (copy)" });
    const chain = withKind(newDraft(), "chain");
    expect(chain.steps.map((s) => [s.agent, s.after])).toEqual([["codex", -1], ["claude", 0]]);
    expect(toSave(withKind(chain, "prompt")).steps).toEqual([]);
  });

  it("adds and removes steps, keeping two to eight that each get the previous answer", () => {
    let steps = withKind(newDraft(), "chain").steps;
    expect(removeStep(steps, 0)).toBe(steps);
    for (let i = 0; i < 10; i++) steps = addStep(steps);
    expect(steps).toHaveLength(8);
    steps = removeStep(steps, 0);
    expect(steps.map((s) => s.after)).toEqual([-1, 0, 1, 2, 3, 4, 5]);
  });
});
