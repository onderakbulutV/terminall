import { describe, expect, it } from "vitest";
import type { EntryView, Timeline } from "@shared/timeline";
import { emptyText, entryFacts, hasToken, keepActive, moveActive, outputLabel, timelineSub, toggleToken } from "./timelineLogic";

const entry = (id: string, more: Partial<EntryView> = {}): EntryView => ({
  id, ts: 0, kind: "tool", provider: "Claude", session: "api", key: "s1", project: "acme", title: "Bash", tool: "Bash",
  detail: "", output: "", status: "", agent: false, folder: "", failed: false, time: "14:05:09", stamp: "2026-12-13 14:05:09", ...more,
});

const timeline = (fields: Partial<Timeline>): Timeline => ({
  title: "Timeline · api", scope: "row", meta: null, hours: 24, total: 0, matched: 0, entries: [], missing: [], notes: [], ...fields,
});

describe("the timeline view", () => {
  it("adds and removes a filter word in the search", () => {
    expect(toggleToken("tests", "is:error")).toBe("tests is:error");
    expect(toggleToken("tests  is:error ", "is:error")).toBe("tests");
    expect(hasToken("x is:tool", "is:tool")).toBe(true);
    expect(hasToken("is:tools", "is:tool")).toBe(false);
  });

  it("counts the entries in the line under the title", () => {
    expect(timelineSub(timeline({ total: 40, matched: 12, entries: [entry("a")] })))
      .toBe("12 of 40 entries · last 24 h · newest 1 shown · ↑/↓ · Enter: details · Tab: this row / all · Esc: close");
    expect(timelineSub(timeline({ total: 1, matched: 1, entries: [entry("a")] }))).toMatch(/^1 of 1 entries · last 24 h · ↑\/↓/);
    expect(emptyText(timeline({ total: 3 }))).toBe("Nothing matches the search");
    expect(emptyText(timeline({}))).toBe("Nothing recorded in the history window");
  });

  it("keeps the same entry highlighted after a reload, or the same place when it is gone", () => {
    const entries = [entry("new"), entry("a"), entry("b")];
    expect(keepActive(entries, "a", 0)).toBe(1);
    expect(keepActive(entries, "gone", 7)).toBe(2);
    expect(keepActive([], null, 3)).toBe(0);
    expect([moveActive(0, -1, 3), moveActive(1, 10, 3), moveActive(0, 1, 0)]).toEqual([0, 2, 0]);
  });

  it("lists an open entry's facts, leaving out an empty tool, status or folder", () => {
    expect(entryFacts(entry("a", { tool: "", project: "" })).map(([k, v]) => `${k}=${v}`))
      .toEqual(["When=2026-12-13 14:05:09", "Provider=Claude", "Session=api", "Project=", "Kind=tool"]);
    expect(outputLabel(entry("a", { kind: "error" }))).toBe("The tool reported a failure without any output.");
    expect(outputLabel(entry("a", { kind: "error", output: "x" }))).toBe("Error output (the end of it)");
    expect(outputLabel(entry("a", { output: "x" }))).toBe("Output");
  });
});
