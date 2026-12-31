import { describe, expect, it } from "vitest";
import { modeChanged, modeLabel, startApprovals, stepsGo, GITHUB_SWITCHES, githubAfter, githubOn } from "./agentModes";

describe("an agent's mode on the page", () => {
  it("is named, and its details say how its steps go now", () => {
    expect(modeLabel("plan")).toBe("Approve the plan");
    expect(stepsGo({ mode: "ask", auto: false, planPending: false })).toBe("After you approve each one");
    expect(stepsGo({ mode: "plan", auto: false, planPending: true })).toBe("Its next building step waits for you to approve the plan");
    expect(stepsGo({ mode: "plan", auto: true, planPending: false })).toBe("By itself, since you approved the plan");
    expect(stepsGo({ mode: "auto", auto: true, planPending: false })).toContain("Auto mode");
  });

  it("says what changed and what starting means", () => {
    expect(modeChanged("plan")).toBe("Plan approval on: the next building step waits for you");
    expect(startApprovals("ask")).toBe("Nothing reaches a session before you approve.");
    expect(startApprovals("plan")).toBe("Steps wait for you until you approve the plan.");
  });
});

describe("what an agent may do on GitHub without asking", () => {
  it("is two switches, where merging comes and goes with the pull request", () => {
    expect(GITHUB_SWITCHES.map((g) => g.id)).toEqual(["pull", "merge"]);
    expect([githubAfter("pull", true), githubAfter("merge", true), githubAfter("merge", false), githubAfter("pull", false)]).toEqual(["pull", "merge", "pull", "ask"]);
    expect([githubOn("ask", "pull"), githubOn("pull", "pull"), githubOn("pull", "merge"), githubOn("merge", "pull")]).toEqual([false, true, false, true]);
  });
});
