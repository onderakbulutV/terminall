import { describe, expect, it } from "vitest";
import type { AgentSummary } from "@shared/agent";
import { agentBar } from "./agentBar";

const summary = (over: Partial<AgentSummary>): AgentSummary => ({ runs: 0, asking: 0, waiting: 0, notes: 0, ...over });
const words = (a: AgentSummary) => agentBar(a)?.parts.map((p) => p.text).join("") ?? null;

describe("the status bar's Agents item", () => {
  it("is hidden with nothing running, and counts the steps in the background and what they ask", () => {
    expect(agentBar(null)).toBeNull();
    expect(agentBar(summary({ waiting: 2 }))).toBeNull();
    expect(words(summary({ runs: 2, asking: 1 }))).toBe("⇉ 2 in the background · 1 asks you");
    expect(words(summary({ runs: 1 }))).toBe("⇉ 1 in the background · running");
  });
});
