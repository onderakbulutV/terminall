import { describe, expect, it } from "vitest";
import type { AgentModel } from "@shared/agentModels";
import { clearAfter, counter, draftedByLabel, isSubmitKey, modelLabel } from "./requestRules";

describe("a message field", () => {
  it("counts its text as it will be sent (trimmed)", () => {
    expect(counter("  hello  ", 4000)).toEqual({ text: "5 / 4,000", over: false });
    expect(counter("x".repeat(4001), 4000)).toEqual({ text: "4,001 / 4,000", over: true });
  });

  it("sends on ⌘Enter, never while an input method composes", () => {
    expect(isSubmitKey({ metaKey: true, key: "Enter" })).toBe(true);
    expect(isSubmitKey({ metaKey: false, key: "Enter" })).toBe(false);
    expect(isSubmitKey({ metaKey: true, key: "Enter", isComposing: true })).toBe(false);
    expect(isSubmitKey({ metaKey: true, key: "Enter", keyCode: 229 })).toBe(false);
  });

  it("is emptied only while it still holds what was sent", () => {
    expect(clearAfter(" a ", "a")).toBe(true);
    expect(clearAfter("a", "a, b")).toBe(false);
  });
});

describe("who supervises, as the model button shows it", () => {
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
