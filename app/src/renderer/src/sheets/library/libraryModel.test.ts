import { describe, expect, it } from "vitest";
import type { LibraryEntry } from "@shared/library";
import { duplicateDraft, kindLine, missingParams, newDraft, rankEntries, withKind } from "./libraryModel";

const entry = (over: Partial<LibraryEntry>): LibraryEntry =>
  ({ id: "e1", name: "Tests", kind: "prompt", text: "Run {{what:the tests}} in {{where}}", description: "", tags: [],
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

  it("says what an entry is for", () => {
    expect(kindLine(entry({ description: "A read-only review" }))).toBe("Prompt — for a Claude Code or Codex session · A read-only review");
    expect(kindLine(entry({ kind: "command" }))).toBe("Command — for a terminal");
  });

  it("starts drafts: a copy has no id, and the kind can change", () => {
    expect(duplicateDraft(entry({}))).toMatchObject({ id: undefined, name: "Tests (copy)" });
    expect(withKind(newDraft(), "command")).toEqual({ name: "", kind: "command", text: "", description: "" });
  });
});
