import { describe, expect, it } from "vitest";
import { allowedFor, roleOf, tierOf } from "@shared/modelTiers";
import { pinSubagents } from "./runs/agents";

describe("model tiers", () => {
  it("place each listed model by its name, and Grok's or an unknown one nowhere yet", () => {
    expect(["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-x"].map((m) => tierOf("claude", m)))
      .toEqual(["strongest", "strongest", "strong", "fast", "unclassified"]);
    expect(["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna", "gpt-5.6-mini", "codex-auto-review"].map((m) => tierOf("codex", m)))
      .toEqual(["strongest", "strong", "fast", "fast", "unclassified"]);
    expect(tierOf("grok", "grok-4")).toBe("unclassified");
  });

  it("give each sub-agent its role: the planner plans, a read-only reviewer reviews, another read-only one helps", () => {
    const slot = (id: string, readOnly = false, keepsPlan = false) => ({ id, label: id, readOnly, keepsPlan });
    expect([roleOf(slot("planner", true, true)), roleOf(slot("reviewer", true)), roleOf(slot("explorer", true)),
      roleOf(slot("developer-1")), roleOf(null)]).toEqual(["plan", "review", "read", "build", "build"]);
  });

  it("let planning, reviewing and building run only on the strongest models, a helper on any, and every role on the default", () => {
    for (const role of ["plan", "review", "build"] as const) {
      expect([allowedFor(role, "claude", "claude-opus-5-5"), allowedFor(role, "claude", "claude-sonnet-5-5"),
        allowedFor(role, "codex", "gpt-6-luna"), allowedFor(role, "grok", "grok-4"), allowedFor(role, "grok", "")])
        .toEqual([true, false, false, false, true]);
    }
    expect([allowedFor("read", "claude", "claude-haiku-5-5"), allowedFor("read", "grok", "grok-4")]).toEqual([true, true]);
  });

  it("pin a background Claude Code step's own sub-agents to its model, and leave the default alone", () => {
    expect(pinSubagents({ PATH: "/bin" }, "claude-opus-5-5")).toEqual({ PATH: "/bin", CLAUDE_CODE_SUBAGENT_MODEL: "claude-opus-5-5",
      CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" });
    expect(pinSubagents({ PATH: "/bin" }, "")).toEqual({ PATH: "/bin" });
  });
});
