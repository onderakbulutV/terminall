import { describe, expect, it } from "vitest";
import { signInNeeded } from "@shared/agentAccounts";
import { signInTarget } from "./signInTarget";

describe("Sign In… beside an error", () => {
  it("follows the agent the core marked, also Grok, whatever the text says", () => {
    expect(signInTarget(signInNeeded("grok"), null, "")).toBe("grok");
    expect(signInTarget(signInNeeded("codex"), "claude", "something else")).toBe("codex");
  });

  it("falls back to the error's own words, and offers nothing for a rate limit", () => {
    expect(signInTarget(null, "claude", "Not logged in · Please run /login")).toBe("claude");
    expect(signInTarget(null, "codex", "429 Too Many Requests: rate limit reached")).toBeNull();
    expect(signInTarget(null, null, "Not logged in")).toBeNull();
  });
});
