import { describe, expect, it } from "vitest";
import type { FeedLine } from "@shared/dashboard";
import { feedHeading, sentLine } from "./feedPresent";

const line = (kind: FeedLine["kind"], ts: number, text = ""): FeedLine =>
  ({ ts, sid: "s1", name: "api-refactor", color: "#fff", kind, tool: "", text, agent: false, error: false, running: false });

describe("the live feed", () => {
  it("is titled by what it shows and counts the last minute", () => {
    const now = 1000;
    const lines = [line("tool", 990), line("prompt", 950), line("done", 900)];
    expect(feedHeading(lines, true, now).title).toBe("Live feed · all  ⚡ last 1m: 2");
    expect(feedHeading(lines, false, now).title).toBe("Live feed · selected only  ⚡ last 1m: 2");
    expect(feedHeading([], false, now).empty).toBe("No activity on the selected row in the last 3 hours  (f: show all)");
    expect(feedHeading([], true, now).empty).toBe("Nothing in the feed yet — activity appears here as sessions work");
  });

  it("reads terminALL's own lines as typed, submitted and answered", () => {
    expect(sentLine(line("dash", 1, "fix the tests"))).toEqual({ icon: "✉", verb: "typed", text: "“fix the tests”" });
    expect(sentLine(line("enter", 1))).toEqual({ icon: "↵", verb: "submitted", text: "" });
    expect(sentLine(line("answer", 1, "1. Yes"))?.verb).toBe("answered");
    expect(sentLine(line("tool", 1))).toBeNull();
  });
});
