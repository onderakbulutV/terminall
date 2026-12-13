import { describe, expect, it } from "vitest";
import { clearAfter, counter, DRAFT_PATIENCE, draftSettlement, draftedByLabel, isSubmitKey, privacyText, projectChoices, requestProblem } from "./requestRules";

describe("the request composer", () => {
  it("counts and limits the request as it will be sent (trimmed)", () => {
    expect(counter("  hello  ", 4000)).toEqual({ text: "5 / 4,000", over: false });
    expect(counter("x".repeat(4001), 4000)).toEqual({ text: "4,001 / 4,000", over: true });
    expect(requestProblem("   ", 10)).toBe("Write a request first");
    expect(requestProblem("x".repeat(11), 10)).toMatch(/11 characters; the limit is 10/);
    expect(requestProblem(" two\nlines ", 10)).toBe("");
  });

  it("drafts on ⌘Enter, never while an input method composes", () => {
    expect(isSubmitKey({ metaKey: true, key: "Enter" })).toBe(true);
    expect(isSubmitKey({ metaKey: false, key: "Enter" })).toBe(false);
    expect(isSubmitKey({ metaKey: true, key: "Enter", isComposing: true })).toBe(false);
    expect(isSubmitKey({ metaKey: true, key: "Enter", keyCode: 229 })).toBe(false);
  });

  it("settles a request being drafted only on its own outcome, and empties it only if it worked", () => {
    const sent = { id: "a1", text: "fix it", since: 0 };
    const ok = { ok: true, error: "" };
    expect(draftSettlement(sent, { drafting: false, drafted: { b2: ok } }, "fix it", 1000)).toBe("wait");
    expect(draftSettlement({ ...sent, id: null }, { drafting: false, drafted: {} }, "fix it", DRAFT_PATIENCE * 2)).toBe("wait");
    expect(draftSettlement(sent, { drafted: { a1: ok } }, "fix it", 1000)).toBe("clear");
    expect(draftSettlement(sent, { drafted: { a1: ok } }, "fix it, and the docs", 1000)).toBe("keep");
    expect(draftSettlement(sent, { drafting: false, drafted: { a1: { ok: false, error: "x" } } }, "fix it", 1000)).toBe("keep");
    expect(draftSettlement(sent, { drafting: true, drafted: {} }, "fix it", DRAFT_PATIENCE * 2)).toBe("wait");
    expect(draftSettlement(sent, { drafting: false, drafted: {} }, "fix it", DRAFT_PATIENCE - 1)).toBe("wait");
    expect(draftSettlement(sent, { drafting: false }, "fix it", DRAFT_PATIENCE + 1)).toBe("keep");
    expect(clearAfter(" a ", "a")).toBe(true);
  });

  it("tells two projects with one name apart in the picker and in the text it puts in", () => {
    const c = projectChoices([{ name: "api", path: "/a/api" }, { name: "api", path: "/b/api" }, { name: "docs-site", path: "/d" }]);
    expect(c.map((p) => p.reference)).toEqual(["api (/a/api)", "api (/b/api)", "docs-site"]);
    expect(c[0].sub).toBe("/a/api · same name as another repository");
    expect(c[2].sub).toBe("/d");
  });

  it("says what drafting sends, and to whom", () => {
    expect(privacyText("fake")).toMatch(/^Drafted on this Mac/);
    expect(privacyText("codex")).toMatch(/go to Codex, with your plan\./);
  });
});

describe("who drafts, as the field shows it", () => {
  it("shows only the model, with API when a key is used", () => {
    expect(draftedByLabel("claude-code", "claude-opus-5-5")).toBe("Opus 5.5");
    expect(draftedByLabel("anthropic", "claude-sonnet-5-5")).toBe("Sonnet 5.5 · API");
    expect(draftedByLabel("codex", "gpt-5-codex")).toBe("gpt-5-codex");
    expect(draftedByLabel("codex", "")).toBe("Codex");
    expect(draftedByLabel("fake", "")).toBe("Built-in splitter");
  });
});
