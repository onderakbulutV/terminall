import { describe, expect, it } from "vitest";
import type { AgentModel } from "@shared/agentModels";
import { clearAfter, counter, DRAFT_PATIENCE, draftSettlement, draftedByLabel, isSubmitKey, modelLabel, privacyText, projectChoices, requestProblem } from "./requestRules";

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
  it("shows the model by the name its CLI lists, else its id, and the provider for its CLI's default", () => {
    const listed: AgentModel[] = [{ id: "model-a", label: "Model A", isDefault: true }, { id: "grok-x", label: "Grok X", isDefault: false }];
    expect(draftedByLabel("claude-code", "model-a", listed)).toBe("Model A");
    expect(draftedByLabel("claude-code", "model-a")).toBe("model-a");              // not discovered (yet): its id
    expect(draftedByLabel("codex", "model-b", listed)).toBe("model-b");
    expect(draftedByLabel("codex", "")).toBe("Codex");
    expect(draftedByLabel("fake", "model-a", listed)).toBe("Built-in splitter");
    expect(modelLabel("model-a", [{ id: "model-a", label: "", isDefault: false }])).toBe("model-a");
  });

  it("names Grok and its listed models", () => {
    const grok: AgentModel[] = [{ id: "grok-x", label: "Grok X", isDefault: true }];
    expect(draftedByLabel("grok", "", grok)).toBe("Grok");
    expect(draftedByLabel("grok", "grok-x", grok)).toBe("Grok X");
    expect(draftedByLabel("grok", "grok-gone", grok)).toBe("grok-gone");
  });
});
