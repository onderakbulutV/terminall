import { describe, expect, it } from "vitest";
import { makeCard } from "./agentTesting";
import { approvalDisabled, approveLabel, changedSections, progressLine, runChangesText, runStatus, slotName, stepNeedsYou } from "./cardText";

describe("a task card's words", () => {
  it("disable every approval while approvals are paused, and only those it alone held come back", () => {
    const free = { clicked: false, waits: false }, clicked = { clicked: true, waits: false }, retargeting = { clicked: false, waits: true };
    expect([free, clicked, retargeting].map((b) => approvalDisabled({ ...b, paused: true }))).toEqual([true, true, true]);
    expect([free, clicked, retargeting].map((b) => approvalDisabled({ ...b, paused: false }))).toEqual([false, true, true]);
  });

  it("names its approval by where it goes and whether it is the first", () => {
    expect(approveLabel(makeCard())).toBe("Approve and send");
    expect(approveLabel(makeCard({ state: "failed" }))).toBe("Approve again and send");
    expect(approveLabel(makeCard({ background: true }))).toBe("Approve and run in the background");
    expect(slotName("developer-1")).toBe("Developer 1");
    expect(stepNeedsYou(makeCard({ state: "delivered" }))).toBe(true);           // no session
  });

  it("saves only the fields you changed, lists split by line", () => {
    const card = makeCard({ goal: "Add retries", changes: ["a", "b"] });
    expect(changedSections(card, { goal: "Add retries", changes: "a\nb" })).toEqual({});
    expect(changedSections(card, { goal: "Add one retry", changes: "a\nb\nc" })).toEqual({ goal: "Add one retry", changes: ["a", "b", "c"] });
  });

  it("says how its session or background run is getting on", () => {
    const p = { status: "working", doing: "Edit app.ts", replies: 1, last: "" };
    expect(progressLine(makeCard({ progress: p }))).toBe("working · Edit app.ts · 1 reply since it was sent");
    expect(runStatus(makeCard({ progress: { ...p, status: "delivered" } }))).toBe("finished");
    expect(runStatus(makeCard({ progress: p, running: true }))).toBe("working · Edit app.ts");
    expect(runStatus(makeCard({ progress: p, stopping: true }))).toBe("Stopping… (waiting for its processes to end)");
  });

  it("lists what a run changed, or why it can't", () => {
    expect(runChangesText({ state: "unavailable", reason: "Not a git repository." }).problem).toBe("Unavailable: Not a git repository.");
    const t = runChangesText({ state: "complete", commits: [{ hash: "abc1234", subject: "Add retries" }], moreCommits: 1,
      files: [{ path: "src/a.ts", status: "modified", old: null, committed: true, uncommitted: true }], moreFiles: 0, ambiguous: "",
      partial: false, startBranch: "main", endBranch: "main", startHead: "", endHead: "", mixed: [] });
    expect([t.commitsHead, t.commits, t.filesHead, t.files, t.none]).toEqual(["2 new commits on main", ["abc1234 Add retries", "and 1 more"],
      "1 file", ["modified · src/a.ts · committed, then changed again"], false]);
  });
});
