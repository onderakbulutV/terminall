import { describe, expect, it } from "vitest";
import { escalate } from "./escalation";
import type { Task } from "./protocol";

const task = (o: Partial<Task> = {}): Task => ({ project: "app", agent: "claude", slot: "", goal: "Fix it", changes: [], constraints: [],
  acceptance: [], model: "claude-sonnet-5-5", effort: "high", ...o });
const allowed = { claude: [{ id: "claude-sonnet-5-5", label: "Sonnet", isDefault: false }, { id: "claude-opus-5-5", label: "Opus", isDefault: true }],
  codex: [{ id: "gpt-7-sol", label: "Sol", isDefault: true }] };
const listed = { ...allowed, codex: [{ id: "gpt-7-sol", label: "Sol", isDefault: true, efforts: ["high", "xhigh"] }] };

describe("a step one tier up", () => {
  it("first thinks harder, then runs on the strongest model its worker may use", () => {
    expect(escalate(task(), 1, allowed, listed)).toEqual({ task: task({ effort: "xhigh" }), changed: "xhigh effort" });
    expect(escalate(task({ effort: "xhigh" }), 1, allowed, listed).changed).toBe("max effort");
    expect(escalate(task(), 2, allowed, listed)).toEqual({ task: task({ model: "claude-opus-5-5", effort: "max" }),
      changed: "model claude-opus-5-5, max effort" });
  });

  it("prefers the newest version of a model to an older one, and moves up from an older one", () => {
    const opus = ["4.6", "5.6", "5.5"].map((v) => ({ id: `claude-opus-${v.replace(".", "-")}`, label: `Opus ${v}`, isDefault: false }));
    for (const model of ["claude-opus-4-6", "claude-sonnet-5-5"]) {
      expect(escalate(task({ model }), 2, { claude: opus }, { claude: opus }).task.model).toBe("claude-opus-5-6");
    }
    expect(escalate(task({ model: "claude-opus-5-6", effort: "max" }), 2, { claude: opus }, { claude: opus }).changed).toBe("");
  });

  it("goes only as high as the model takes, and leaves what can't go up", () => {
    const codex = task({ agent: "codex", model: "gpt-7-sol", effort: "xhigh" });
    expect(escalate(codex, 2, allowed, listed)).toEqual({ task: codex, changed: "" });
    expect(escalate(task({ effort: "max", model: "claude-opus-5-5" }), 2, allowed, listed).changed).toBe("");
    expect(escalate(task({ agent: "any", model: "" }), 2, allowed, listed).changed).toBe("max effort");   // no model to choose
  });
});
