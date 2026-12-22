import { describe, expect, it } from "vitest";
import type { AgentPull } from "@shared/agent";
import { pullChips, watchLine } from "./pullRow";

const pull = (over: Partial<AgentPull> = {}): AgentPull => ({
  project: "/w/tool", slug: "acme/tool", number: 7, url: "", branch: "feature/x", base: "main", pushed: "a", head: "a", state: "open",
  draft: true, checks: "pending", failing: [], review: "", mergeable: "unknown", blocked: "", approvals: 0, rebase: true, checkedAt: 1,
  problem: "", watch: 0, fixes: 0, fixing: "", fixReady: false, sent: [], ignored: 0, ...over,
});

describe("the pull request row", () => {
  it("says draft and running checks first", () => {
    expect(pullChips(pull()).map((c) => c.label)).toEqual(["Draft", "Checks running"]);
  });

  it("names failing checks, conflicts, a needed review and commits terminALL didn't push", () => {
    const chips = pullChips(pull({ draft: false, checks: "failing", failing: ["test", "lint"], mergeable: "no", approvals: 1, head: "b" }));
    expect(chips.map((c) => c.label)).toEqual(["Checks failed", "Conflicts", "Needs a review", "New commits"]);
    expect(chips[0].title).toBe("test, lint");
  });

  it("says only merged or closed at the end", () => {
    expect(pullChips(pull({ state: "merged" }))).toEqual([{ label: "Merged", tone: "ok" }]);
    expect(pullChips(pull({ state: "closed" }))).toEqual([{ label: "Closed", tone: "muted" }]);
  });
});

describe("the watch line", () => {
  it("says what the agent fixes, how many fixes went out and what wasn't sent", () => {
    expect(watchLine(pull(), false)).toBe("");
    expect(watchLine(pull({ fixing: "checks", fixes: 1 }), true)).toBe("The agent is fixing the failing checks · watching, 1 of 3 fixes pushed");
    expect(watchLine(pull({ fixReady: true, ignored: 2 }), false)).toBe("A fix waits for you to push it · 2 review threads by others not sent");
  });
});
