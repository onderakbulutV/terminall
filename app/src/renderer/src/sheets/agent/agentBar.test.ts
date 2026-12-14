import { describe, expect, it } from "vitest";
import type { AgentSummary } from "@shared/agent";
import { agentBar } from "./agentBar";

const summary = (over: Partial<AgentSummary>): AgentSummary => ({ chains: [], ready: 0, runs: 0, asking: 0, waiting: 0, ...over });
const words = (a: AgentSummary) => agentBar(a)?.parts.map((p) => p.text).join("") ?? null;
const chain = (state: string) => ({ project: "acme-api", step: 2, steps: 3, state, agent: "Codex" });

describe("the header's General Agent Chat item", () => {
  it("is hidden with nothing to show, and counts the cards to approve", () => {
    expect(agentBar(null)).toBeNull();
    expect(agentBar(summary({}))).toBeNull();
    expect(words(summary({ ready: 1 }))).toBe("⇉ 1 card to approve");
    expect(words(summary({ ready: 3 }))).toBe("⇉ 3 cards to approve");
  });

  it("follows one chain's step, several chains, or the background runs", () => {
    expect(words(summary({ chains: [chain("awaiting approval")] }))).toBe("⇉ acme-api 2/3 Codex · approve");
    expect(words(summary({ chains: [chain("sending"), chain("blocked")] }))).toBe("⇉ 2 chains · 1 needs you");
    expect(words(summary({ chains: [chain("sending"), chain("sending")] }))).toBe("⇉ 2 chains · running");
    expect(words(summary({ runs: 2, asking: 1 }))).toBe("⇉ 2 in the background · 1 asks you");
    expect(words(summary({ runs: 1 }))).toBe("⇉ 1 in the background · running");
    expect(agentBar(summary({ chains: [chain("sending")] }))?.title).toBe("acme-api: step 2 of 3 — sending\nGeneral Agent Chat (g)");
  });
});
