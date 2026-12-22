import { describe, expect, it } from "vitest";
import { helperChips } from "./helperRow";

describe("the helpers row", () => {
  it("says who reads beside the step and how each stands", () => {
    expect(helperChips([
      { round: 2, slot: "reviewer", label: "Reviewer", worker: "codex", goal: "Review the last commit", state: "running", note: "" },
      { round: 2, slot: "explorer", label: "Explorer", worker: "claude", goal: "Find the retry", state: "failed", note: "It ran longer than 20 minutes." },
    ])).toEqual([
      { key: "reviewer-0", label: "Reviewer · reading", tone: "warn", title: "Reviewer (Codex, read-only): Review the last commit" },
      { key: "explorer-1", label: "Explorer · no answer", tone: "err",
        title: "Explorer (Claude Code, read-only): Find the retry. It ran longer than 20 minutes." },
    ]);
  });
});
